// First, before the app's modules read it.
import { VARIANT } from "./setup/development-variant";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { SAMPLE_ORIGIN } from "../src/sample-server/identity";
import { sampleServerInfo } from "../src/sample-server/lifecycle";
import { addServer, SERVERS_KEY } from "../src/servers/store";
import { apiClientFor } from "../src/servers/transport";
import { resolveCell, tableModelsOf } from "@mdxserve/shared/cell-anchor";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const CHECKS = "/sample/Developer checks";

beforeEach(async () => {
	await AsyncStorage.clear();
	await AsyncStorage.setItem(
		SERVERS_KEY,
		JSON.stringify({
			servers: addServer(
				[],
				sampleServerInfo(),
				[{ url: SAMPLE_ORIGIN, source: "sample" }],
				new Date(),
			),
		}),
	);
});

describe.each(["light", "dark"] as const)(
	`the developer checks in a ${VARIANT} build (%s)`,
	(theme) => {
		beforeEach(async () => {
			await act(() => Uniwind.setTheme(theme));
		});

		it("are a folder of the sample server, and open its diagrams (U22)", async () => {
			await renderRouter(APP_ROUTES);
			const library = within(screen.getByTestId("library-content"));
			await fireEvent.press(await library.findByLabelText("Developer checks on Sample server"));
			await fireEvent.press(await screen.findByLabelText("Document Diagrams"));
			expect(await screen.findByRole("heading", { name: "Diagrams" })).toBeOnTheScreen();
			expect(await screen.findByText("Left to right (top-down when folded)")).toBeOnTheScreen();
		});
	},
);

describe("the developer checks' documents", () => {
	it("are the selection, code, diagram, variant and API explorer checks", async () => {
		const listing = await apiClientFor(SAMPLE_ORIGIN).getFolderListing.query({ path: CHECKS });
		expect(listing.entries.map((entry) => entry.name).sort()).toEqual([
			"api-explorer.mdx",
			"api-specs",
			"code.md",
			"diagrams.md",
			"selection.md",
			"tables.mdx",
			"variants.mdx",
		]);
	});

	it("answer getApiExplorer for the API explorer check, compared, alone and as code", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		const path = `${CHECKS}/api-explorer.mdx`;
		const compared = await client.getApiExplorer.query({ path, id: "photos-api" });
		expect(compared.kind).toBe("ok");
		if (compared.kind !== "ok") return;
		expect(compared.spec.title).toBe("Photo Library API");
		expect(compared.before).not.toBeNull();
		expect(compared.differences?.length).toBeGreaterThan(0);
		const alone = await client.getApiExplorer.query({ path, id: "photos-api-alone" });
		expect(alone).toMatchObject({ kind: "ok", before: null });
		const code = await client.getApiExplorer.query({ path, id: "invites" });
		expect(code).toMatchObject({ kind: "ok", spec: { interfaceType: "code", title: "Invites" } });
		if (code.kind === "ok") expect(code.differences?.length).toBeGreaterThan(0);
		expect(await client.getApiExplorer.query({ path, id: "no-such-block" })).toEqual({
			kind: "no-block",
		});
	});

	it("seed a thread on the builtin's Delta price and one on the Markdown Time header, each on its cell", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		const path = `${CHECKS}/tables.mdx`;
		const { document } = await client.getDocument.query({ path });
		const { threads, diagnostics } = await client.getDocComments.query({ path });
		expect(diagnostics).toEqual([]);
		const tables = tableModelsOf(document as never);
		const where = threads.map((thread) => {
			const { cell, quote } = thread.anchor;
			if (!cell) return { id: thread.id, kind: "text" };
			const match = resolveCell(cell, quote, tables);
			return { id: thread.id, kind: match.kind, table: cell.table, row: cell.row?.id ?? null };
		});
		expect(where).toEqual([
			{ id: "delta-price", kind: "cell", table: "table-menu-builtin", row: "Delta" },
			{
				id: "time-header",
				kind: "cell",
				table: expect.stringMatching(/^markdown-table-/),
				row: null,
			},
		]);
	});

	it("hold the code check's short sample and its long ones, highlighted to the caps", async () => {
		const { document } = await apiClientFor(SAMPLE_ORIGIN).getDocument.query({
			path: `${CHECKS}/code.md`,
		});
		const code: { title: string | null; value: string; tokens?: unknown }[] = [];
		const visit = (node: unknown) => {
			if (Array.isArray(node)) return node.forEach(visit);
			if (node === null || typeof node !== "object") return;
			const record = node as Record<string, unknown>;
			if (record.type === "code") code.push(record as never);
			Object.values(record).forEach(visit);
		};
		visit(document.children);
		const [short, long, plain] = code;
		expect(short.value.split("\n")).toHaveLength(8);
		expect(short.value).toContain('\treturn "Hello, 👋🏽 " + name;   \n}\n\n\n');
		expect(short.value.split("\n").some((line) => line.length === 200)).toBe(true);
		expect(short.tokens).toBeDefined();
		expect(long.value.split("\n")).toHaveLength(1000);
		expect(long.value.length).toBeGreaterThan(60_000);
		expect(long.tokens).toBeDefined();
		expect(plain.value.split("\n")).toHaveLength(3000);
		expect(plain.tokens).toBeUndefined();
	});

	it("hold the selection sample, every heading level and every callout tone", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		const selection = JSON.stringify(
			(await client.getDocument.query({ path: `${CHECKS}/selection.md` })).document,
		);
		for (const kind of ["strong", "link", "inlineCode", "emphasis", "delete", "footnoteReference"])
			expect(selection).toContain(`"type":"${kind}"`);
		const variants = JSON.stringify(
			(await client.getDocument.query({ path: `${CHECKS}/variants.mdx` })).document,
		);
		for (const level of [1, 2, 3, 4, 5, 6]) expect(variants).toContain(`"level":${level}`);
		for (const tone of ["note", "tip", "ok", "warn", "danger"])
			expect(variants).toContain(`"tone":"${tone}"`);
		for (const variant of ["solid", "outline"])
			expect(variants).toContain(`"variant":"${variant}"`);
	});
});
