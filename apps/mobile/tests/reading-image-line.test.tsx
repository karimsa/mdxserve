import { describe, expect, it, jest } from "@jest/globals";
import { render, screen } from "@testing-library/react-native";
import "../src/global.css";
import type { DocumentTree } from "@mdxserve/client/document/tree-types";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { BlockChildren } from "@mdxserve/ui/document/nodes";
import { appDocumentEnvironment } from "../src/document-environment";
import { documentRows } from "../src/document/rows";

jest.mock("expo-image", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		Image: (props: { alt?: string }) => createElement(View, { accessibilityLabel: props.alt }),
	};
});

const element = (tag: string, attrs: Record<string, string>, children: unknown[] = []) => ({
	type: "element",
	id: null,
	tag,
	attrs,
	children,
});

// The top of the repository's README as the server parses it: the logo, the title and tagline
// (its `<h1>` and `<p>` become paragraphs), the two badges, each an `<a>` around an `<img>`
// (their `<p align="center">` is dropped), then the first paragraph of text.
const README = {
	schemaVersion: 1,
	metadata: {},
	toc: [],
	children: [
		{
			type: "preamble",
			id: "~preamble",
			children: [
				element("img", {
					src: "https://raw.githubusercontent.com/karimsa/mdxserve/main/apps/web/src/public/favicon.svg",
					alt: "mdxserve logo",
					width: "96",
					height: "96",
				}),
				{ type: "paragraph", children: [{ type: "text", value: "mdxserve" }] },
				{
					type: "paragraph",
					children: [{ type: "text", value: "The prettiest way to view Markdown and MDX." }],
				},
				element("a", { href: "https://www.npmjs.com/package/@karimsa/mdxserve" }, [
					element("img", {
						src: "https://img.shields.io/npm/v/@karimsa/mdxserve",
						alt: "npm version",
					}),
				]),
				element("a", { href: "LICENSE" }, [
					element("img", {
						src: "https://img.shields.io/badge/license-MIT-blue",
						alt: "MIT license",
					}),
				]),
				{ type: "paragraph", children: [{ type: "text", value: "Point it at a folder." }] },
			],
		},
	],
} as unknown as DocumentTree;

describe("the README's line of badges", () => {
	const { rows } = documentRows(README);

	it("is one row of the document, between the tagline and the text", () => {
		expect(rows.map((row) => row.nodes.length)).toEqual([1, 1, 1, 2, 1]);
		expect(rows[3].nodes.map((node) => node.type === "element" && node.tag)).toEqual(["a", "a"]);
	});

	it("draws both badges in one line of text, side by side, not one under the other", async () => {
		await render(
			<DocumentEnvironmentProvider value={appDocumentEnvironment}>
				<BlockChildren nodes={rows[3].nodes} />
			</DocumentEnvironmentProvider>,
		);
		const lineOf = (label: string) => {
			let node = screen.getByLabelText(label).parent;
			while (node && node.type !== "Text") node = node.parent;
			// The outermost text the badge is in: the line.
			while (node?.parent && node.parent.type === "Text") node = node.parent;
			return node;
		};
		expect(lineOf("npm version")).not.toBeNull();
		expect(lineOf("npm version")).toBe(lineOf("MIT license"));
	});

	it("leaves the logo, alone on its line, a row of its own", () => {
		expect(rows[0].nodes).toEqual([
			README.children[0].type === "preamble" && README.children[0].children[0],
		]);
	});
});
