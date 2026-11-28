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
