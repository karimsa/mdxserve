// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { afterEach, expect, it } from "vitest";
import { EditorTableKit } from "../src/editor/table";

let editor: Editor | undefined;

afterEach(() => {
	editor?.destroy();
	editor = undefined;
});

function roundTrip(markdown: string): string {
	editor = new Editor({
		extensions: [StarterKit, ...EditorTableKit, Markdown],
		content: markdown,
		contentType: "markdown",
	});
	return editor.getMarkdown();
}

// A `|` inside a table cell has to be written `\|`, even inside inline code,
// or it ends the cell. The section editor drops the backslash, so saving a
// section with such a table splits the cell in two and moves the rest of the
// code span out of the backticks: `{ a }` is then an MDX expression, and the
// save is refused as "the markdown doesn't compile".
it("keeps an escaped pipe inside inline code in a table cell", () => {
	const source = ["| Call | Note |", "| --- | --- |", "| `{ a } \\| { b }` | either |"].join("\n");

	const output = roundTrip(source);

	expect(output).toContain("`{ a } \\| { b }`");
});

it("keeps an escaped pipe in plain text in a table cell", () => {
	const source = ["| Call | Note |", "| --- | --- |", "| one \\| two | either |"].join("\n");

	const output = roundTrip(source);

	expect(output).toContain("one \\| two");
});

it("reads a saved table back as the same cells", () => {
	const source = ["| Call | Note |", "| --- | --- |", "| `{ a } \\| { b }` | one \\| two |"].join(
		"\n",
	);

	const once = roundTrip(source);
	editor?.destroy();
	const twice = roundTrip(once);

	expect(twice).toBe(once);
	const bodyRow = editor?.state.doc.firstChild?.child(1);
	expect(bodyRow?.childCount).toBe(2);
	expect(bodyRow?.child(0).textContent).toBe("{ a } | { b }");
	expect(bodyRow?.child(1).textContent).toBe("one | two");
});
