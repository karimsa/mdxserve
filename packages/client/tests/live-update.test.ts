import { describe, expect, it, vi } from "vitest";
import {
	createLiveUpdateClient,
	REFUSED_RETRY_DELAY_MS,
	RETRY_DELAY_MAX_MS,
	RETRY_DELAY_MS,
	type DocChangeCause,
	type LiveUpdateSocket,
} from "../live-update.js";

/** A socket.io client socket stand-in: records emits and lets a test fire events. */
class FakeSocket implements LiveUpdateSocket {
	connected = false;
	readonly emitted: Array<{ event: string; payload: unknown }> = [];
	ackWith: unknown = { ok: true };
	readonly delays = { min: 1000, max: 5000 };
	readonly io = {
		reconnectionDelay: (ms: number) => {
			this.delays.min = ms;
		},
		reconnectionDelayMax: (ms: number) => {
			this.delays.max = ms;
		},
	};
	private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();

	on(event: string, listener: (...args: unknown[]) => void): void {
		this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
	}

	emit(event: string, payload?: unknown, ack?: (result: unknown) => void): void {
		this.emitted.push({ event, payload });
		ack?.(this.ackWith);
	}

	fire(event: string, ...args: unknown[]): void {
		for (const listener of this.listeners.get(event) ?? []) listener(...args);
	}

	close(): void {
		this.connected = false;
	}

	connect(): void {
		this.connected = true;
		this.fire("connect");
	}

	drop(): void {
		this.connected = false;
		this.fire("disconnect");
	}

	/** Emits since the last call, as `event path` strings. */
	takeEmitted(): string[] {
		const taken = this.emitted.map(({ event, payload }) =>
			payload === undefined ? event : `${event} ${(payload as { path: string }).path}`,
		);
		this.emitted.length = 0;
		return taken;
	}
}

function setup() {
	const socket = new FakeSocket();
	const client = createLiveUpdateClient(socket);
	const docs: Array<[string, DocChangeCause]> = [];
	let listings = 0;
	let roots = 0;
	client.onDocChanged((path, cause) => docs.push([path, cause]));
	client.onListingChanged(() => {
		listings += 1;
	});
	client.onRootsChanged(() => {
		roots += 1;
	});
	return {
		socket,
		client,
		docs,
		counts: () => ({ listings, roots }),
	};
}

describe("createLiveUpdateClient", () => {
	it("joins the open document once the socket connects, without a stale signal", () => {
		const { socket, client, docs, counts } = setup();
		client.joinDocument("/r/a.md");
		expect(socket.takeEmitted()).toEqual([]);
		socket.connect();
		expect(socket.takeEmitted()).toEqual(["join /r/a.md"]);
		expect(docs).toEqual([]);
		expect(counts()).toEqual({ listings: 0, roots: 0 });
	});

	it("rejoins and signals everything stale on every reconnect", () => {
		const { socket, client, docs, counts } = setup();
		socket.connect();
		client.joinDocument("/r/a.md");
		socket.takeEmitted();

		for (const round of [1, 2]) {
			socket.drop();
			socket.connect();
			expect(socket.takeEmitted()).toEqual(["join /r/a.md"]);
			expect(docs).toHaveLength(round);
			expect(docs[round - 1]).toEqual(["/r/a.md", "stale"]);
			expect(counts()).toEqual({ listings: round, roots: round });
		}
	});

	it("signals everything stale when the first connection only succeeds after failing", () => {
		const { socket, client, docs, counts } = setup();
		client.joinDocument("/r/a.md");
		socket.fire("connect_error", new Error("xhr poll error"));
		socket.connect();
		expect(socket.takeEmitted()).toEqual(["join /r/a.md"]);
		expect(docs).toEqual([["/r/a.md", "stale"]]);
		expect(counts()).toEqual({ listings: 1, roots: 1 });
	});

	it("signals only the listing and roots on a reconnect with no document open", () => {
		const { socket, docs, counts } = setup();
		socket.connect();
		socket.drop();
		socket.connect();
		expect(socket.takeEmitted()).toEqual([]);
		expect(docs).toEqual([]);
		expect(counts()).toEqual({ listings: 1, roots: 1 });
	});

	it("attributes doc-changed to the open document", () => {
		const { socket, client, docs } = setup();
		socket.connect();
		socket.fire("doc-changed");
		expect(docs).toEqual([]);
		client.joinDocument("/r/a.md");
		socket.fire("doc-changed");
		expect(docs).toEqual([["/r/a.md", "changed"]]);
	});

	it("leaves the previous document when another opens, and rejoining one marks it stale", () => {
		const { socket, client, docs } = setup();
		socket.connect();
		client.joinDocument("/r/a.md");
		client.leaveDocument("/r/a.md");
		client.joinDocument("/r/b.md");
		client.joinDocument("/r/a.md");
		expect(socket.takeEmitted()).toEqual([
			"join /r/a.md",
			"leave /r/a.md",
			"join /r/b.md",
			"leave /r/b.md",
			"join /r/a.md",
		]);
		expect(docs).toEqual([["/r/a.md", "stale"]]);
	});

	it("ignores a leave for a document that is not open", () => {
		const { socket, client } = setup();
		socket.connect();
		client.joinDocument("/r/a.md");
		client.leaveDocument("/r/b.md");
		expect(socket.takeEmitted()).toEqual(["join /r/a.md"]);
		socket.fire("doc-changed");
	});

	it("drops a signal that arrives with a payload", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { socket, client, docs, counts } = setup();
		socket.connect();
		client.joinDocument("/r/a.md");
		socket.fire("doc-changed", { path: "/r/other.md" });
		socket.fire("listing-changed", "x");
		expect(docs).toEqual([]);
		expect(counts()).toEqual({ listings: 0, roots: 0 });
		expect(warn).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});

	it("warns when the server refuses a join or sends a malformed ack", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { socket, client } = setup();
		socket.connect();
		socket.ackWith = { ok: false };
		client.joinDocument("/r/a.md");
		expect(warn).toHaveBeenCalledTimes(1);
		// Opening b leaves a, so both acks are malformed.
		socket.ackWith = "nonsense";
		client.joinDocument("/r/b.md");
		expect(warn).toHaveBeenCalledTimes(3);
		warn.mockRestore();
	});

	it("backs off to a slow retry when the server refuses the handshake, and recovers on connect", () => {
		const { socket } = setup();
		// A server that is down: socket.io's usual pace.
		socket.fire("connect_error", Object.assign(new Error("xhr poll error"), { description: 0 }));
		socket.fire("connect_error", new Error("timeout"));
		expect(socket.delays).toEqual({ min: RETRY_DELAY_MS, max: RETRY_DELAY_MAX_MS });
		// A refused handshake: once a minute.
		socket.fire("connect_error", Object.assign(new Error("xhr poll error"), { description: 403 }));
		expect(socket.delays).toEqual({ min: REFUSED_RETRY_DELAY_MS, max: REFUSED_RETRY_DELAY_MS });
		socket.connect();
		expect(socket.delays).toEqual({ min: RETRY_DELAY_MS, max: RETRY_DELAY_MAX_MS });
	});

	it("stops calling a listener after it unsubscribes", () => {
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		const listener = vi.fn();
		const unsubscribe = client.onListingChanged(listener);
		socket.connect();
		socket.fire("listing-changed");
		unsubscribe();
		socket.fire("listing-changed");
		expect(listener).toHaveBeenCalledTimes(1);
	});
});

describe("a handshake refused for its token", () => {
	const unauthorized = Object.assign(new Error("unauthorized"), { data: { code: "unauthorized" } });

	it("refreshes the session and connects again at once", async () => {
		const socket = new FakeSocket();
		const onUnauthorized = vi.fn(async () => "ok" as const);
		createLiveUpdateClient(socket, { onUnauthorized });
		socket.fire("connect_error", unauthorized);
		await vi.waitFor(() => expect(socket.connected).toBe(true));
		expect(onUnauthorized).toHaveBeenCalledTimes(1);
		// Not the slow retry of a handshake refused for its Host or Origin.
		expect(socket.delays.min).toBe(RETRY_DELAY_MS);
	});

	it("does not connect again when the refresh is refused, and tries later when it got no answer", async () => {
		vi.useFakeTimers();
		try {
			const refused = new FakeSocket();
			createLiveUpdateClient(refused, { onUnauthorized: async () => "unauthorized" });
			refused.fire("connect_error", unauthorized);
			await vi.advanceTimersByTimeAsync(RETRY_DELAY_MAX_MS * 2);
			expect(refused.connected).toBe(false);

			const offline = new FakeSocket();
			createLiveUpdateClient(offline, { onUnauthorized: async () => "unreachable" });
			offline.fire("connect_error", unauthorized);
			await vi.advanceTimersByTimeAsync(RETRY_DELAY_MAX_MS - 1);
			expect(offline.connected).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(offline.connected).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("open requests", () => {
	/** Fire an open request and resolve with what the client acknowledged, or "none". */
	function request(socket: FakeSocket, payload: unknown): Promise<unknown> {
		return new Promise((resolve) => {
			socket.fire("open-document", payload, (reply: unknown) => resolve(reply));
			setTimeout(() => resolve("none"), 50);
		});
	}

	it("acknowledges with what the handler answered", async () => {
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		socket.connect();
		const opened: string[] = [];
		client.onOpenRequest(async (path) => {
			opened.push(path);
			return path.endsWith("b.md") ? "asked" : "opened";
		});
		expect(await request(socket, { path: "/r/a.md" })).toEqual({ result: "opened" });
		expect(await request(socket, { path: "/r/b.md" })).toEqual({ result: "asked" });
		expect(opened).toEqual(["/r/a.md", "/r/b.md"]);
	});

	it("leaves a request unanswered with no handler, a removed one, or a malformed payload", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		socket.connect();
		expect(await request(socket, { path: "/r/a.md" })).toBe("none");
		const handler = vi.fn(async () => "opened" as const);
		const remove = client.onOpenRequest(handler);
		expect(await request(socket, { path: "" })).toBe("none");
		expect(await request(socket, "nonsense")).toBe("none");
		expect(handler).not.toHaveBeenCalled();
		remove();
		expect(await request(socket, { path: "/r/a.md" })).toBe("none");
		expect(handler).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it("uses the latest handler, and removing an older one keeps it", async () => {
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		socket.connect();
		const first = vi.fn(async () => "opened" as const);
		const second = vi.fn(async () => "asked" as const);
		const removeFirst = client.onOpenRequest(first);
		client.onOpenRequest(second);
		removeFirst();
		expect(await request(socket, { path: "/r/a.md" })).toEqual({ result: "asked" });
		expect(first).not.toHaveBeenCalled();
	});

	it("leaves a request unanswered when the handler fails", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		socket.connect();
		client.onOpenRequest(async () => {
			throw new Error("no route");
		});
		expect(await request(socket, { path: "/r/a.md" })).toBe("none");
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});
});

describe("focus", () => {
	it("reports focus only while connected", () => {
		const socket = new FakeSocket();
		const client = createLiveUpdateClient(socket);
		client.reportFocus();
		expect(socket.takeEmitted()).toEqual([]);
		socket.connect();
		client.reportFocus();
		expect(socket.takeEmitted()).toEqual(["focused"]);
	});

	it("reports focus on every connect while in front, and not while behind", () => {
		let inFront = true;
		const socket = new FakeSocket();
		createLiveUpdateClient(socket, { isFocused: () => inFront });
		socket.connect();
		expect(socket.takeEmitted()).toEqual(["focused"]);
		socket.drop();
		inFront = false;
		socket.connect();
		expect(socket.takeEmitted()).toEqual([]);
	});
});
