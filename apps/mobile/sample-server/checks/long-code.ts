/**
 * The code check's document (`code.md`), written when the sample server's data is generated:
 * a short highlighted sample with the cases selection has to get right, and long ones near the
 * highlighting caps, 1,000 highlighted lines and 3,000 plain ones.
 */
export function codeCheckMarkdown(): string {
	const short = [
		"function greet(name) {",
		'\treturn "Hello, 👋🏽 " + name;   ',
		"}",
		"",
		"",
		"// 漢字 comment",
		`const wide = "${"w".repeat(184)}";`,
		"export { greet, wide };",
	].join("\n");
	const long = Array.from(
		{ length: 1000 },
		(_, line) => `const v${String(line).padStart(4, "0")} = "${"s".repeat(45)}";`,
	).join("\n");
	const plain = Array.from(
		{ length: 3000 },
		(_, line) => `line ${line + 1}: ${"x".repeat(line % 30)}`,
	).join("\n");
	return [
		"# Code check",
		"",
		"Select code and choose Copy or Comment. Line 2 of the short sample ends in three spaces on",
		"purpose, so a selection to its end runs three cells past the semicolon.",
		"",
		'```ts title="short · line 2 ends in 3 spaces"',
		short,
		"```",
		"",
		"## Long samples",
		"",
		'```ts title="long · 1,000 lines"',
		long,
		"```",
		"",
		'```text title="long-plain · 3,000 lines"',
		plain,
		"```",
		"",
	].join("\n");
}
