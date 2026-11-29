import { describe, expect, it } from "@jest/globals";
import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import "../src/global.css";
import type { BlockNode, InlineNode } from "@mdxserve/client/document/tree-types";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { appDocumentEnvironment } from "../src/document-environment";

// The app has no stylesheet rule that spaces a document's blocks, as the web's prose rules do:
// each block carries its own vertical margin. A block builtin (two callouts one after another)
// gets the same as a paragraph, so it never touches the block beside it.

const text = (value: string): InlineNode => ({ type: "text", value });
const paragraph: BlockNode = { type: "paragraph", children: [text("Between.")] };
const callout = (tone: string): BlockNode => ({
	type: "component",
	id: null,
	name: "Callout",
	props: { tone },
	children: [text("Careful.")],
});
const inlineBadge: BlockNode = {
	type: "paragraph",
	children: [{ type: "component", id: null, name: "Badge", props: {}, children: [text("New")] }],
};

function verticalMargins(json: unknown): { top: number; bottom: number } {
	const style = StyleSheet.flatten((json as { props: { style?: never } }).props.style) ?? {};
	const both = (style as { marginVertical?: number; margin?: number }).marginVertical ?? 0;
	return {
		top: (style as { marginTop?: number }).marginTop ?? both,
		bottom: (style as { marginBottom?: number }).marginBottom ?? both,
	};
}

async function draw(nodes: BlockNode[]) {
	const { toJSON } = await render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<NodeList nodes={nodes} />
		</DocumentEnvironmentProvider>,
	);
	return toJSON();
}

describe("space around a block builtin in the app", () => {
	it("gives a callout the vertical margin a paragraph has", async () => {
		const paragraphRoot = await draw([paragraph]);
		const calloutRoot = await draw([callout("note")]);
		const expected = verticalMargins(paragraphRoot);
		expect(expected.top).toBeGreaterThan(0);
		expect(verticalMargins(calloutRoot)).toEqual(expected);
	});

	it("puts a gap between two callouts one after the other", async () => {
		const drawn = (await draw([callout("note"), callout("tip")])) as unknown;
		const roots = Array.isArray(drawn)
			? drawn
			: ((drawn as { children: unknown[] }).children ?? []);
		expect(roots).toHaveLength(2);
		expect(verticalMargins(roots[0]).bottom + verticalMargins(roots[1]).top).toBeGreaterThan(0);
	});

	it("adds no margin to a builtin inside a line of text", async () => {
		const root = (await draw([inlineBadge])) as { children: unknown[] };
		const badge = (root.children ?? []).find(
			(child) => typeof child === "object" && child !== null,
		);
		if (badge) expect(verticalMargins(badge)).toEqual({ top: 0, bottom: 0 });
	});
});
