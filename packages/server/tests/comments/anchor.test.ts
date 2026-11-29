import { describe, expect, it } from "vitest";
import type { Root } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMdx from "remark-mdx";
import remarkGfm from "remark-gfm";
import {
	anchorDiagnostics,
	collectBlocks,
	normalizeText,
	resolveAnchorStatically,
} from "../../src/comments/anchor.js";
import type { CommentThread } from "../../src/comments/schema.js";
import { validateSource } from "../../src/validation/validate.js";
import { builtinRegistry } from "../helpers/components.js";
import { createMetadataPort } from "../helpers/metadata.js";

/** Parse the way `DocumentService` does, so the blocks match what the server anchors to. */
function parse(source: string): Root {
	return unified().use(remarkParse).use(remarkMdx).use(remarkGfm).parse(source) as Root;
}

const tree = parse(
	"Intro line.\n\n# Install\n\nRun the *installer* now.\n\n| a | b |\n| - | - |\n| cell one | cell two |\n\n```sh\nnpm  i\n```\n\n## Install\n\nSecond section text.\n",
);
const collected = collectBlocks(tree);

function thread(id: string, anchor: CommentThread["anchor"], resolved = false): CommentThread {
	return { id, anchor, resolved, messages: [{ id: "m", author: "human", body: "x" }] };
}

describe("normalizeText", () => {
	it("collapses whitespace runs and trims", () => {
		expect(normalizeText("  a \n\t b  c ")).toBe("a b c");
		expect(normalizeText(" \n ")).toBe("");
	});
});

describe("resolveAnchorStatically", () => {
	it("resolves each state", () => {
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "Run the installer now.",
				quote: "installer",
			}),
		).toBe("exact");
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "Run the installer now.",
				quote: "missing",
			}),
		).toBe("block");
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "gone entirely",
				quote: "gone",
			}),
		).toBe("section");
		expect(
			resolveAnchorStatically(collected, {
				heading: "Renamed",
				block: "Run the installer now.",
				quote: "x",
			}),
		).toBe("detached");
	});

	it("normalizes a hand-written anchor before comparing", () => {
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "Run  the\ninstaller now.",
				quote: " the\n installer",
			}),
		).toBe("exact");
	});

	it("handles the null heading, table cells, code, and headings as blocks", () => {
		expect(
			resolveAnchorStatically(collected, { heading: null, block: "Intro line.", quote: "Intro" }),
		).toBe("exact");
		expect(
			resolveAnchorStatically(collected, {
				heading: null,
				block: "Run the installer now.",
				quote: "x",
			}),
		).toBe("section");
		expect(
			resolveAnchorStatically(collected, { heading: "Install", block: "cell two", quote: "cell" }),
		).toBe("exact");
		expect(
			resolveAnchorStatically(collected, { heading: "Install", block: "npm i", quote: "npm" }),
		).toBe("exact");
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "Install",
				quote: "Install",
			}),
		).toBe("exact");
	});

	it("searches same-named headings in document order", () => {
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "Second section text.",
				quote: "Second",
			}),
		).toBe("exact");
	});

	it("matches a block suffix", () => {
		expect(
			resolveAnchorStatically(collected, {
				heading: "Install",
				block: "installer now.",
				quote: "installer",
			}),
		).toBe("exact");
	});
});

describe("anchorDiagnostics", () => {
	it("warns only for open threads whose heading or block is missing", () => {
		const diagnostics = anchorDiagnostics(
			tree,
			{ children: [] },
			[
				thread("ok", { heading: "Install", block: "Run the installer now.", quote: "installer" }),
				thread("lost-block", { heading: "Install", block: "gone", quote: "gone" }),
				thread("lost-heading", { heading: "Nope", block: "gone", quote: "gone" }),
				thread("resolved", { heading: "Nope", block: "gone", quote: "gone" }, true),
			],
			new Map([["lost-block", { line: 7, column: 5 }]]),
		);
		expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
			expect.stringContaining("lost-block"),
			expect.stringContaining("lost-heading"),
		]);
		expect(
			diagnostics.every(
				(diagnostic) => diagnostic.severity === "warning" && diagnostic.code === "comment-anchor",
			),
		).toBe(true);
		expect(diagnostics[0]).toMatchObject({ line: 7, column: 5 });
	});
});

describe("headings longer than the stored limit", () => {
	it("matches an anchor holding the browser's truncated heading", () => {
		const long = "word ".repeat(80).trim();
		const longTree = parse(`## ${long}\n\nA paragraph under the long heading.\n`);
		const stored = normalizeText(long).slice(0, 300).trimEnd();
		expect(stored.length).toBeLessThan(long.length);
		const state = resolveAnchorStatically(collectBlocks(longTree), {
			heading: stored,
			block: "A paragraph under the long heading.",
			quote: "paragraph",
		});
		expect(state).toBe("exact");
	});
});

describe.each(["md", "mdx"])("validate on table cell anchors (.%s)", (extension) => {
	const BODY = `# Costs

| Service | Region | Cost |
| - | - | - |
| Search | EU | 1234.5 |
| Cart | US | 88 |

<DataTable
  id="perf"
  rowKey="service"
  columns={[{ key: "service", label: "Service", type: "text" }, { key: "cost", label: "Cost", type: "number" }]}
  data={[{ service: "Search", cost: 10 }]}
/>
`;

	function cellThread(id: string, quote: string, cell: string): string {
		return `  - id: ${id}
    anchor:
      heading: Costs
      block: "${quote}"
      quote: "${quote}"
      cell:
${cell
	.trim()
	.split("\n")
	.map((line) => `        ${line}`)
	.join("\n")}
    messages:
      - id: m1
        author: human
        body: Why?
`;
	}

	async function validate(threads: string[]) {
		return validateSource({
			metadata: createMetadataPort(),
			source: `---\ncomments:\n${threads.join("")}---\n${BODY}`,
			path: `/docs/costs.${extension}`,
			registry: builtinRegistry,
		});
	}

	it("says nothing for a cell that is found, changed or not, Markdown or DataTable", async () => {
		const result = await validate([
			cellThread(
				"md",
				"1234.5",
				"version: 1\ntable: markdown-table-v2-x\ncolumn: { label: Cost, index: 2 }\nrow: { id: Search, index: 0 }\ncontext: [{ column: Region, value: EU }]",
			),
			cellThread(
				"changed",
				"999",
				"version: 1\ntable: perf\ncolumn: { key: cost, label: Cost, index: 1 }\nrow: { id: Search, index: 0 }",
			),
			cellThread(
				"header",
				"Service",
				"version: 1\ntable: perf\ncolumn: { key: service, label: Service, index: 0 }\ncontext: [{ column: Cost }]",
			),
		]);
		expect(result.diagnostics.filter((diagnostic) => diagnostic.code === "comment-anchor")).toEqual(
			[],
		);
	});

	it("warns when the cell is gone from its table, and when the table is gone", async () => {
		const result = await validate([
			cellThread(
				"row-gone",
				"5",
				"version: 1\ntable: perf\ncolumn: { key: cost, label: Cost, index: 1 }\nrow: { id: Ledger, index: 4 }",
			),
			cellThread(
				"table-gone",
				"5",
				"version: 1\ntable: removed\ncolumn: { label: Cost, index: 1 }\nrow: { id: Ledger, index: 4 }",
			),
		]);
		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				severity: "warning",
				code: "comment-anchor",
				message:
					'Comment thread "row-gone": its cell was not found in the table "perf": row "Ledger", column "Cost".',
				line: 3,
			}),
			expect.objectContaining({
				severity: "warning",
				code: "comment-anchor",
				message: 'Comment thread "table-gone": its table "removed" was not found.',
			}),
		]);
		expect(result.ok).toBe(true);
	});
});
