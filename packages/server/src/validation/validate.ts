import type { Image, Root, RootContent } from "mdast";
import type { MetadataPort } from "../docs/metadata-port.js";
import { DocumentService } from "../document/service.js";
import { DOCUMENT_DIAGNOSTIC_CODES } from "../document/diagnostics.js";
import { isScreenshotSrc, loneImage } from "../document/screenshots.js";
import { assetUrl } from "../assets/url.js";
import type { Registry } from "../components/registry.js";
import { parseComments } from "../comments/frontmatter.js";
import { anchorDiagnostics } from "../comments/anchor.js";
import { chartDiagramKeyword, chartDiagramMessage } from "@mdxserve/shared/mermaid-chart";
import { API_SPEC_DIAGNOSTIC_CODES, type ApiSpecsService } from "../api-specs/service.js";

/** Every code `mdxserve validate` reports: the document's own, then the checks layered on top. */
export const DIAGNOSTIC_CODES = [
	...DOCUMENT_DIAGNOSTIC_CODES,
	"mermaid-chart",
	"frontmatter-metadata",
	"frontmatter-comments",
	"comment-anchor",
	...API_SPEC_DIAGNOSTIC_CODES,
] as const;

type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

export interface Diagnostic {
	severity: "error" | "warning";
	code: DiagnosticCode;
	message: string;
	line?: number;
	column?: number;
	endLine?: number;
	endColumn?: number;
	component?: string;
	prop?: string;
	suggestions?: string[];
}

export interface ValidationResult {
	ok: boolean;
	path: string;
	diagnostics: Diagnostic[];
	/**
	 * Advisory guidance for the agent that wrote the doc — things that are not
	 * wrong, but that a builtin would present better. Never affects `ok`.
	 */
	hints: string[];
}

/**
 * `mermaid-chart` errors for mermaid blocks that draw a chart the `<Chart>`
 * builtin draws better. Reads the restricted mdast `DocumentService.parse`
 * returns, for the source position of each block. Pure and synchronous.
 * @internal Exported for its tests.
 */
export function analyzeTree(tree: Root): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];

	function visit(node: RootContent | Root) {
		if (node.type === "code" && node.lang === "mermaid") {
			const keyword = chartDiagramKeyword(node.value);
			if (keyword !== null) {
				diagnostics.push({
					severity: "error",
					code: "mermaid-chart",
					message: chartDiagramMessage(keyword),
					line: node.position?.start.line,
					column: node.position?.start.column,
					endLine: node.position?.end.line,
					endColumn: node.position?.end.column,
				});
			}
		}
		if ("children" in node && Array.isArray(node.children)) {
			for (const child of node.children as RootContent[]) visit(child);
		}
	}

	visit(tree);
	return diagnostics;
}

/** Alt text or path mentioning "screen" (screen-recording, login-screen, Screens/, …). */
const SCREEN_WORD = /screen/i;

/**
 * Collect advisory hints from the mdast tree. A Markdown image whose path
 * contains "screenshot" and is alone in its paragraph is already shown as
 * the `<Screenshot>` builtin, so it gets none. Two kinds remain, each one
 * hint listing its lines:
 *
 * - an image whose path contains "screenshot" but that is not alone in a
 *   paragraph (it sits in a sentence, a link or a one-line builtin), so it
 *   stays a plain inline image;
 * - an image whose alt text or path mentions "screen" but whose path does not
 *   contain "screenshot", which is probably a screenshot left unframed.
 *
 * Pure and synchronous, like `analyzeTree`.
 * @internal Exported for its tests.
 */
export function collectHints(tree: Root): string[] {
	const inlineLines: number[] = [];
	const unframedLines: number[] = [];

	function visit(node: RootContent | Root, framed: Image | undefined) {
		if (node.type === "image" && node !== framed) {
			const line = node.position?.start.line;
			if (line !== undefined) {
				if (isScreenshotSrc(node.url)) inlineLines.push(line);
				else if (SCREEN_WORD.test(node.alt ?? "") || SCREEN_WORD.test(node.url))
					unframedLines.push(line);
			}
		}
		if ("children" in node && Array.isArray(node.children)) {
			const lone = node.type === "paragraph" ? loneImage(node.children) : undefined;
			const frames = lone?.type === "image" && isScreenshotSrc(lone.url) ? lone : undefined;
			for (const child of node.children as RootContent[]) visit(child, frames);
		}
	}

	visit(tree, undefined);

	const hints: string[] = [];
	if (inlineLines.length > 0) {
		hints.push(
			inlineLines.length === 1
				? `Line ${inlineLines[0]} has a screenshot image (its path contains "screenshot") that is not alone in its paragraph, so it is shown as a plain image. ${ALONE_ADVICE}`
				: `Lines ${inlineLines.join(", ")} have screenshot images (their paths contain "screenshot") that are not alone in their paragraphs, so they are shown as plain images. ${ALONE_ADVICE}`,
		);
	}
	if (unframedLines.length > 0) {
		hints.push(
			`${unframedLines.length === 1 ? `Line ${unframedLines[0]} has a Markdown image that looks` : `Lines ${unframedLines.join(", ")} have Markdown images that look`} like a screenshot (the alt text or path mentions "screen"). An image alone in its paragraph whose path contains "screenshot" is shown as the <Screenshot> builtin, a macOS window frame with an expand view that pans and zooms: rename the file, or write <Screenshot src alt title caption> to add a caption. Run \`mdxserve components show Screenshot\` for the props.`,
		);
	}
	return hints;
}

const ALONE_ADVICE =
	"Put each one on its own line, with a blank line before and after, to show it as the <Screenshot> builtin: a macOS window frame with an expand view that pans and zooms.";

export interface ValidateSourceInput {
	metadata: MetadataPort;
	source: string;
	path: string;
	registry: Registry;
	/**
	 * Checks each `ApiExplorer`'s spec files. Left out where no root is mounted to read them
	 * under (`mdxserve validate` with no server) and when checking a save, which a spec file
	 * that changed on its own must not refuse.
	 */
	apiSpecs?: Pick<ApiSpecsService, "checkDocument">;
}

/**
 * Parse `source` with `DocumentService.parse`, the same function that builds
 * the tree a reader gets, and report its diagnostics; then add the checks
 * that only matter to an author: frontmatter metadata and comments, comment
 * anchors, mermaid charts, the spec files `ApiExplorer` blocks name, and
 * screenshot hints.
 */
export async function validateSource(input: ValidateSourceInput): Promise<ValidationResult> {
	const { path: filePath, registry } = input;

	const parsed = new DocumentService(registry, assetUrl).parse(input.source, filePath);
	const diagnostics: Diagnostic[] = [...parsed.diagnostics];
	// A section that failed to parse has no tree to check; its syntax error is
	// the only thing worth the author's attention there.
	const parsedFully = !parsed.diagnostics.some((diagnostic) => diagnostic.code === "mdx-syntax");
	diagnostics.push(...analyzeTree(parsed.mdast));

	diagnostics.push(...input.metadata.parseMetadata(input.source).diagnostics);
	const comments = parseComments(input.source);
	diagnostics.push(...comments.diagnostics);
	if (parsedFully)
		diagnostics.push(
			...anchorDiagnostics(parsed.mdast, parsed.tree, comments.threads, comments.positions),
		);

	if (input.apiSpecs) {
		for (const found of await input.apiSpecs.checkDocument(filePath, parsed.tree)) {
			const range = parsed.ranges.get(found.blockId);
			diagnostics.push({
				severity: found.severity,
				code: found.code,
				message: found.message,
				line: range?.startLine,
				endLine: range?.endLine,
				component: "ApiExplorer",
				prop: found.prop,
			});
		}
	}

	const ok = !diagnostics.some((diagnostic) => diagnostic.severity === "error");
	const hints = parsedFully ? collectHints(parsed.mdast) : [];
	return { ok, path: filePath, diagnostics, hints };
}
