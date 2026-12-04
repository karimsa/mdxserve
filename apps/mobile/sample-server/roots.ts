/**
 * The sample server's roots: which files each one serves, relative to this folder.
 * `scripts/sample-server/build.ts` parses them with the server's own procedures and writes
 * `assets/generated/sample-server/<file>.json` for each. A `development` root is generated
 * every time but only a development build's bundle loads it.
 */
import { codeCheckMarkdown } from "./checks/long-code";

export interface SampleRoot {
	name: string;
	/** The generated JSON's base name. */
	file: string;
	development?: boolean;
	/**
	 * A folder (copied whole, less `exclude`, which names paths inside it, into the root or into
	 * its folder `into`), one file, or a file written from `text`.
	 */
	files: readonly (
		| { from: string; exclude?: readonly string[]; into?: string }
		| { write: string; text: () => string }
	)[];
}

export const SAMPLE_ROOTS: readonly SampleRoot[] = [
	{
		name: "Examples",
		file: "examples",
		files: [
			// The web's section editor is what it is about, and the app has not got one.
			{ from: "../../../example", exclude: ["08-diagram-authoring.md"] },
			{ from: "00-start-here.md" },
			// An agent's plan with a review thread: the App Store screenshots show it (apps/app-store).
			{ from: "01-example-plan.mdx" },
		],
	},
	{
		// The development build's own checks, which a release bundle never holds.
		name: "Developer checks",
		file: "checks",
		development: true,
		files: [
			{ from: "checks", exclude: ["long-code.ts"] },
			{ write: "code.md", text: codeCheckMarkdown },
			// The API explorer check's specs: the server tests' own, a before and an after.
			{ from: "../../../packages/server/tests/fixtures/api-specs", into: "api-specs" },
		],
	},
];
