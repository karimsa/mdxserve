/** Fence languages that mean "no highlighting", as the web client has them. */
const PLAIN = new Set(["text", "txt", "plain", "plaintext"]);

/**
 * The Shiki language a fence's `lang` names, by the rule the web client uses
 * (apps/web/src/highlight.ts): the name itself when Shiki bundles a grammar under it (an id or
 * an alias), else its lowercase form when that is an alias. Null for no language, a plain one,
 * or one Shiki does not know: the block is not highlighted.
 */
export function resolveLanguage(
	lang: string | null,
	names: ReadonlySet<string>,
	aliases: ReadonlyMap<string, string>,
): string | null {
	if (lang === null || PLAIN.has(lang.toLowerCase())) return null;
	if (names.has(lang)) return lang;
	return aliases.get(lang.toLowerCase()) ?? null;
}
