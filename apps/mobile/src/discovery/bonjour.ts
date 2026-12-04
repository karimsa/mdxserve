import { BONJOUR_TYPE } from "@mdxserve/shared/discovery";
import { useEffect, useState } from "react";
import { z } from "zod";
import { BonjourBrowser, type BonjourBrowserNative } from "../../modules/bonjour-browser";
import type { BonjourService } from "./found";

/** What browsing the local network gives the screen. */
export type BonjourState =
	/** No native module: Expo Go, a build from before it, tests. */
	| { kind: "unavailable" }
	/**
	 * Not looking: not on screen, or the app is in the background. `services` is what was found
	 * last, still shown: stopping a browse is ours to do, not news that the servers left.
	 */
	| { kind: "idle"; services: BonjourService[] }
	| { kind: "browsing"; services: BonjourService[] }
	/** The reader refused local network access; iOS never asks again. */
	| { kind: "denied" }
	| { kind: "failed"; message: string };

const servicesSchema = z.array(
	z.object({ name: z.string().max(255), txt: z.record(z.string(), z.string()) }),
);

/**
 * The list in an `onServices` event, or an error that says what was wrong with it. The native
 * side sends JSON so a decoding problem is never silent.
 * @internal Exported for its tests.
 */
export function parseServices(
	json: string,
): { kind: "ok"; services: BonjourService[] } | { kind: "error"; message: string } {
	let value: unknown;
	try {
		value = JSON.parse(json);
	} catch {
		return { kind: "error", message: "The browser sent something that is not JSON." };
	}
	const parsed = servicesSchema.safeParse(value);
	return parsed.success
		? { kind: "ok", services: parsed.data }
		: {
				kind: "error",
				message: `The browser's list did not decode: ${parsed.error.issues[0]?.message ?? "unknown"}`,
			};
}

/**
 * How long the browse outlives the last screen that looked: one screen opening the next (the
 * empty home screen opening Add a server) keeps the same browse instead of restarting it.
 */
const STOP_AFTER_MS = 1000;
/** How long a list found by one screen is shown at once by the next, while browsing resumes. */
const KEEP_FOUND_MS = 60_000;

/**
 * One browse of the network shared by every screen that looks (the empty home screen and Add a
 * server): the native browser is a single object, so it is started for the first screen and
 * stopped after the last. What was found is kept a minute after it stops, so a screen that
 * starts looking right after another does not start empty.
 */
interface Session {
	users: number;
	state: BonjourState;
	listeners: Set<(state: BonjourState) => void>;
	stop?: () => void;
	stopping?: ReturnType<typeof setTimeout>;
	found?: { services: BonjourService[]; at: number };
	/**
	 * The browse is ready (NWBrowser `.ready`), so what it reports is the answer, even nothing.
	 * Waiting on the network or failed (`.waiting`, `.failed`) it is not: services it reports
	 * gone then are kept, since a network that dropped is not a server that left.
	 */
	healthy: boolean;
	/** What the browse last reported, kept apart from what is shown while it is not ready. */
	reported?: BonjourService[];
}

const sessions = new WeakMap<BonjourBrowserNative, Session>();

function sessionFor(native: BonjourBrowserNative): Session {
	let session = sessions.get(native);
	if (session === undefined) {
		session = {
			users: 0,
			state: { kind: "idle", services: [] },
			listeners: new Set(),
			healthy: false,
		};
		sessions.set(native, session);
	}
	return session;
}

function publish(session: Session, update: (current: BonjourState) => BonjourState): void {
	session.state = update(session.state);
	if (session.state.kind === "browsing") {
		session.found = { services: session.state.services, at: Date.now() };
	}
	for (const listener of [...session.listeners]) listener(session.state);
}

function begin(native: BonjourBrowserNative, session: Session): void {
	const kept =
		session.found !== undefined && Date.now() - session.found.at < KEEP_FOUND_MS
			? session.found.services
			: [];
	session.state = { kind: "browsing", services: kept };
	session.healthy = false;
	session.reported = undefined;
	const onServices = native.addListener("onServices", (event) => {
		const parsed = parseServices(event.services);
		publish(session, (current) => {
			if (parsed.kind !== "ok") return { kind: "failed", message: parsed.message };
			session.reported = parsed.services;
			if (session.healthy || current.kind !== "browsing") {
				return { kind: "browsing", services: parsed.services };
			}
			// Not ready: add what it reports, drop nothing.
			const names = new Set(parsed.services.map((service) => service.name));
			return {
				kind: "browsing",
				services: [
					...parsed.services,
					...current.services.filter((service) => !names.has(service.name)),
				],
			};
		});
	});
	const onState = native.addListener("onState", (event) => {
		const recovered = !session.healthy && event.state === "browsing";
		session.healthy = event.state === "browsing";
		// Ready again: what it reported while not ready, removals included, is the answer now.
		// The browse sends a list only when it changes, so it may send none after recovering.
		const reported = session.reported;
		if (recovered && reported !== undefined) {
			publish(session, () => ({ kind: "browsing", services: reported }));
			return;
		}
		if (event.state === "denied") publish(session, () => ({ kind: "denied" }));
		else if (event.state === "failed") {
			const message = event.message.length > 0 ? event.message : `error ${event.code}`;
			// NWBrowser waits out a network change; what it found stays listed meanwhile.
			publish(session, (current) =>
				current.kind === "browsing" && current.services.length > 0
					? current
					: { kind: "failed", message },
			);
		} else if (event.state === "browsing") {
			publish(session, (current) =>
				current.kind === "browsing" ? current : { kind: "browsing", services: [] },
			);
		}
	});
	native.start(BONJOUR_TYPE);
	session.stop = () => {
		native.stop();
		onServices.remove();
		onState.remove();
	};
}

/** The services a state shows: what was found, while browsing or stopped. */
function shownServices(state: BonjourState): BonjourService[] {
	return state.kind === "browsing" || state.kind === "idle" ? state.services : [];
}

/**
 * Browse for `_mdxserve._tcp` while `active`, through `native` (the app's Expo module; null in
 * Expo Go). Browsing stops when no active screen is left (L2); screens that look at once share
 * one browse.
 */
export function useBonjour(
	active: boolean,
	native: BonjourBrowserNative | null = BonjourBrowser,
): BonjourState {
	const [state, setState] = useState<BonjourState>(
		native === null ? { kind: "unavailable" } : { kind: "idle", services: [] },
	);
	useEffect(() => {
		if (native === null) {
			setState({ kind: "unavailable" });
			return undefined;
		}
		if (!active) {
			// Keep showing what was found until a browse that is ready says otherwise.
			setState((current) => ({ kind: "idle", services: shownServices(current) }));
			return undefined;
		}
		const session = sessionFor(native);
		session.users += 1;
		if (session.stopping !== undefined) {
			clearTimeout(session.stopping);
			session.stopping = undefined;
		}
		if (session.stop === undefined) begin(native, session);
		session.listeners.add(setState);
		setState(session.state);
		return () => {
			session.listeners.delete(setState);
			session.users -= 1;
			if (session.users === 0) {
				session.stopping = setTimeout(() => {
					session.stopping = undefined;
					session.stop?.();
					session.stop = undefined;
					session.state = { kind: "idle", services: shownServices(session.state) };
				}, STOP_AFTER_MS);
			}
		};
	}, [active, native]);
	return state;
}
