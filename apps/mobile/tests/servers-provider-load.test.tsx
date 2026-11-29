import { describe, expect, it } from "@jest/globals";
import { act, renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { ServersProvider, useServers } from "../src/servers/ServersProvider";
import type { KeyValueStorage } from "../src/servers/storage";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const info: ServerInfo = {
	id: ID,
	name: "box",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [],
};

describe("ServersProvider before the saved list is read", () => {
	it("refuses to add a found server, so the list being read is never overwritten", async () => {
		const writes: string[] = [];
		let finishRead: (value: string | null) => void = () => {};
		const storage: KeyValueStorage = {
			getItem: () => new Promise((resolve) => (finishRead = resolve)),
			setItem: async (_key, value) => {
				writes.push(value);
			},
		};
		const wrapper = ({ children }: { children: ReactNode }) => (
			<ServersProvider storage={storage} probe={async () => ({ kind: "failed", cause: "none" })}>
				{children}
			</ServersProvider>
		);
		const { result } = await renderHook(() => useServers(), { wrapper });
		let added: ReturnType<typeof result.current.addConfirmed> | undefined;
		await act(async () => {
			added = result.current.addConfirmed({
				kind: "confirmed",
				info,
				answered: [{ url: "http://192.168.1.10:4040", source: "bonjour-lan" }],
			});
		});
		expect(added?.kind).toBe("error");
		expect(writes).toEqual([]);
		await act(async () => finishRead(JSON.stringify({ servers: [] })));
		expect(result.current.loaded).toBe(true);
	});
});

describe("ServersProvider saving a paired server", () => {
	function setup(answers: Array<"ok" | "fails">) {
		const writes: string[] = [];
		const pending: Array<() => void> = [];
		const storage: KeyValueStorage = {
			getItem: async () => JSON.stringify({ servers: [] }),
			setItem: (_key, value) =>
				new Promise<void>((resolve, reject) => {
					const answer = answers.shift() ?? "ok";
					pending.push(() => {
						if (answer === "ok") {
							writes.push(value);
							resolve();
						} else reject(new Error("disk full"));
					});
				}),
		};
		const wrapper = ({ children }: { children: ReactNode }) => (
			<ServersProvider storage={storage} probe={async () => ({ kind: "failed", cause: "none" })}>
				{children}
			</ServersProvider>
		);
		return { storage, wrapper, writes, pending };
	}

	const check = {
		kind: "confirmed" as const,
		info: { ...info, auth: "jwt" },
		answered: [{ url: "https://box.tail1.ts.net", source: "qr" as const }],
	};

	it.each([
		["fails", "the later write fails too", ["fails", "fails"], "error", []],
		["is saved", "the later write carries it", ["fails", "ok"], "added", [ID]],
	] as const)(
		"%s only when a change queued behind its failed write does: %s",
		async (_, __, answers, kind, stored) => {
			const { wrapper, writes, pending } = setup([...answers]);
			const { result } = await renderHook(() => useServers(), { wrapper });
			await act(async () => {});
			let outcome: string | undefined;
			await act(async () => {
				void result.current.addPaired(check).then((added) => (outcome = added.kind));
			});
			expect(pending).toHaveLength(1);
			// A connection check records an address while the pairing's write is out.
			await act(async () => result.current.recordReached(check.info, "https://box.tail1.ts.net"));
			await act(async () => pending.shift()?.());
			expect(outcome).toBeUndefined();
			await act(async () => pending.shift()?.());
			expect(outcome).toBe(kind);
			const last = writes.at(-1);
			const ids =
				last === undefined
					? []
					: JSON.parse(last).servers.map((server: { id: string }) => server.id);
			expect(ids).toEqual(stored);
		},
	);
});
