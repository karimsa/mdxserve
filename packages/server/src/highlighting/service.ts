import { performance } from "node:perf_hooks";
import type { HighlighterCore, LanguageRegistration } from "shiki/core";
import { designTokenTheme } from "@mdxserve/shared/code-theme";
import type { BlockNode, DocumentTree } from "../document/schema.js";
import { encodeStyle } from "@mdxserve/shared/code-tokens";
import { encodeLine } from "./encode.js";
import { resolveLanguage } from "./languages.js";

type CodeNode = Extract<BlockNode, { type: "code" }>;

export interface HighlightLimits {
	/** A block with more lines is not highlighted. */
	blockLines: number;
	/** A block with more UTF-8 bytes of code is not highlighted. */
	blockBytes: number;
	/** A line this long or longer is left plain (Shiki's `tokenizeMaxLineLength`). */
	lineLength: number;
	/**
	 * Shiki stops tokenising one line after this long (its `tokenizeTimeLimit`) and colours the
	 * rest of the line as it stands, which differs from the web. A chunk that takes this long may
	 * hold such a line, so its block is left plain and not cached.
	 */
	lineMs: number;
	/** Lines tokenised in one go before the event loop gets a turn. */
	chunkLines: number;
	/** Lines one document may have tokenised; blocks past it are not highlighted. */
	documentLines: number;
	/** Tokenising time one document may use; blocks past it are not highlighted. */
	documentMs: number;
	/** Characters of code whose tokens are kept for the next read. */
	cacheChars: number;
}

/** @internal Exported for its tests. */
export const DEFAULT_LIMITS: HighlightLimits = {
	blockLines: 1000,
	blockBytes: 64 * 1024,
	lineLength: 1000,
	lineMs: 1000,
	chunkLines: 50,
	documentLines: 20_000,
	documentMs: 5000,
	cacheChars: 4 * 1024 * 1024,
};

export type HighlightResult =
	/** One `[length, style, …]` array per line (see the code node's `tokens`). */
	| { kind: "ok"; tokens: number[][] }
	/** No language, a plain one, or one Shiki has no grammar for. */
	| { kind: "unsupported" }
	/** Over the per-block line or byte limit. */
	| { kind: "too-large" }
	/** The document's line or time budget ran out. */
	| { kind: "over-budget" }
	/** A chunk of lines took as long as Shiki allows one line, so a line may be cut short. */
	| { kind: "timed-out" }
	/** Shiki failed (a grammar or the engine would not load). */
	| { kind: "error"; message: string };

/** What one document may still spend on tokenising. */
interface Budget {
	lines: number;
	deadline: number;
}

interface Languages {
	names: ReadonlySet<string>;
	aliases: ReadonlyMap<string, string>;
	load: (name: string) => Promise<LanguageRegistration[]>;
}

const THEME = designTokenTheme.name ?? "mdxserve-tokens";

/**
 * A line's runs made to cover exactly `length` characters: the `\r`s a line ends with are not
 * tokenised (see `tokenisedText`) and become a plain run. Null when the runs are longer than
 * the line, which Shiki never gives.
 */
function fitLine(encoded: number[], length: number): number[] | null {
	let total = 0;
	for (let pair = 0; pair < encoded.length; pair += 2) total += encoded[pair];
	if (total > length) return null;
	if (total === length) return encoded;
	const plain = encodeStyle("plain", 0);
	if (encoded.at(-1) === plain) encoded[encoded.length - 2] += length - total;
	else encoded.push(length - total, plain);
	return encoded;
}

/**
 * The text Shiki tokenises for a chunk of lines: each line without the `\r`s it ends with, so
 * that joining lines with `\n` never makes a `\r\n` that Shiki would read as one line break.
 */
function tokenisedText(lines: readonly string[]): string {
	return lines.map((line) => line.replace(/\r+$/, "")).join("\n");
}

function yieldToEventLoop(): Promise<void> {
	return new Promise((resolve) => setImmediate(resolve));
}

/** Every code node of a tree, in document order, wherever it is nested. */
function codeNodesOf(tree: DocumentTree): CodeNode[] {
	const found: CodeNode[] = [];
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) {
			for (const item of value) visit(item);
			return;
		}
		if (typeof value !== "object" || value === null) return;
		const node = value as { type?: unknown; children?: unknown; items?: unknown; tabs?: unknown };
		if (node.type === "code") {
			found.push(node as CodeNode);
			return;
		}
		visit(node.children);
		visit(node.items);
		visit(node.tabs);
	};
	visit(tree.children);
	return found;
}

/**
 * Syntax highlighting with Shiki and the web client's code theme, for clients that draw tokens
 * themselves. Shiki, its Oniguruma engine and each grammar load the first time they are needed
 * and stay loaded; tokens are cached by language and code. Tokenising runs a chunk of lines at
 * a time and gives the event loop a turn before each chunk, so neither a large block nor many
 * short ones hold the server up for long.
 */
export class HighlightingService {
	private highlighter: Promise<HighlighterCore> | null = null;
	private languages: Promise<Languages> | null = null;
	private readonly grammars = new Map<string, Promise<void>>();
	/** Tokens by language and code, least recently used first. */
	private readonly cache = new Map<string, { tokens: number[][]; chars: number }>();
	private cachedChars = 0;

	constructor(private readonly limits: HighlightLimits = DEFAULT_LIMITS) {}

	/**
	 * Fills `tokens` on each code node of `tree` that can be highlighted, in document order,
	 * within one document's budget. Nodes that cannot keep no `tokens`. Mutates and returns
	 * `tree`, which the caller has just parsed.
	 */
	async highlightTree(tree: DocumentTree): Promise<DocumentTree> {
		const budget = this.newBudget();
		for (const node of codeNodesOf(tree)) {
			const result = await this.highlightWithin(node.lang, node.value, budget);
			if (result.kind === "ok") node.tokens = result.tokens;
		}
		return tree;
	}

	/** Highlights one block as `lang`, with a document's budget of its own. */
	highlight(lang: string | null, code: string): Promise<HighlightResult> {
		return this.highlightWithin(lang, code, this.newBudget());
	}

	private newBudget(): Budget {
		return {
			lines: this.limits.documentLines,
			deadline: performance.now() + this.limits.documentMs,
		};
	}

	private async highlightWithin(
		lang: string | null,
		code: string,
		budget: Budget,
	): Promise<HighlightResult> {
		if (lang === null) return { kind: "unsupported" };
		let languages: Languages;
		try {
			languages = await this.loadLanguages();
		} catch (error) {
			return { kind: "error", message: String(error) };
		}
		const name = resolveLanguage(lang, languages.names, languages.aliases);
		if (name === null) return { kind: "unsupported" };

		const lines = code.split(/\r?\n/);
		if (lines.length > this.limits.blockLines || Buffer.byteLength(code) > this.limits.blockBytes) {
			return { kind: "too-large" };
		}
		const key = `${name}\u0000${code}`;
		const cached = this.cache.get(key);
		if (cached) {
			this.cache.delete(key);
			this.cache.set(key, cached);
			return { kind: "ok", tokens: cached.tokens };
		}
		if (lines.length > budget.lines || performance.now() >= budget.deadline) {
			return { kind: "over-budget" };
		}

		let highlighter: HighlighterCore;
		try {
			highlighter = await this.loadHighlighter();
			await this.loadGrammar(highlighter, languages, name);
		} catch (error) {
			return { kind: "error", message: String(error) };
		}

		const tokens: number[][] = [];
		let grammarState: ReturnType<HighlighterCore["getLastGrammarState"]> | undefined;
		for (let start = 0; start < lines.length; start += this.limits.chunkLines) {
			// Every chunk, a block's first included: a document of many short blocks gives the
			// event loop a turn between them as a long block does between its chunks.
			await yieldToEventLoop();
			if (performance.now() >= budget.deadline) return { kind: "over-budget" };
			const chunk = lines.slice(start, start + this.limits.chunkLines);
			const chunkStart = performance.now();
			const themed = highlighter.codeToTokensBase(tokenisedText(chunk), {
				lang: name,
				theme: THEME,
				grammarState,
				tokenizeMaxLineLength: this.limits.lineLength,
				tokenizeTimeLimit: this.limits.lineMs,
			});
			if (performance.now() - chunkStart >= this.limits.lineMs) return { kind: "timed-out" };
			grammarState = highlighter.getLastGrammarState(themed);
			for (const [index, line] of themed.entries()) {
				const encoded = fitLine(encodeLine(line), chunk[index].length);
				if (encoded === null) return { kind: "error", message: "tokens do not fit the line" };
				tokens.push(encoded);
			}
		}
		budget.lines -= lines.length;
		this.remember(key, code.length, tokens);
		return { kind: "ok", tokens };
	}

	private remember(key: string, chars: number, tokens: number[][]): void {
		if (chars > this.limits.cacheChars || this.cache.has(key)) return;
		this.cache.set(key, { tokens, chars });
		this.cachedChars += chars;
		for (const [oldest, entry] of this.cache) {
			if (this.cachedChars <= this.limits.cacheChars) break;
			this.cache.delete(oldest);
			this.cachedChars -= entry.chars;
		}
	}

	private loadHighlighter(): Promise<HighlighterCore> {
		this.highlighter ??= (async () => {
			const [{ createHighlighterCore }, { createOnigurumaEngine }] = await Promise.all([
				import("shiki/core"),
				import("shiki/engine/oniguruma"),
			]);
			return createHighlighterCore({
				themes: [designTokenTheme],
				langs: [],
				engine: createOnigurumaEngine(import("shiki/wasm")),
			});
		})();
		// A failed start is tried again on the next block rather than kept.
		this.highlighter.catch(() => {
			this.highlighter = null;
		});
		return this.highlighter;
	}

	private loadLanguages(): Promise<Languages> {
		this.languages ??= import("shiki/langs").then(({ bundledLanguages, bundledLanguagesInfo }) => {
			const aliases = new Map<string, string>();
			for (const info of bundledLanguagesInfo) {
				for (const alias of info.aliases ?? []) aliases.set(alias, info.id);
			}
			const loaders = bundledLanguages as Record<
				string,
				() => Promise<{ default: LanguageRegistration[] }>
			>;
			return {
				names: new Set(Object.keys(bundledLanguages)),
				aliases,
				load: async (name) => (await loaders[name]()).default,
			};
		});
		this.languages.catch(() => {
			this.languages = null;
		});
		return this.languages;
	}

	private loadGrammar(highlighter: HighlighterCore, languages: Languages, name: string) {
		let loading = this.grammars.get(name);
		if (!loading) {
			loading = languages.load(name).then((grammar) => highlighter.loadLanguage(grammar));
			this.grammars.set(name, loading);
			loading.catch(() => this.grammars.delete(name));
		}
		return loading;
	}
}
