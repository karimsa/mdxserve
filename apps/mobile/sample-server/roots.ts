/**
 * The sample server's roots: which files each one serves, relative to this folder.
 * `scripts/sample-server/build.ts` parses them with the server's own procedures and writes
 * `assets/generated/sample-server/<file>.json` for each. A `development` root is generated
 * every time but only a development build's bundle loads it.
 */
export interface SampleRoot {
	name: string;
	/** The generated JSON's base name. */
	file: string;
	development?: boolean;
	/** A folder (copied whole, less `exclude`, which names paths inside it) or one file. */
	files: readonly { from: string; exclude?: readonly string[] }[];
}

export const SAMPLE_ROOTS: readonly SampleRoot[] = [
	{
		name: "Examples",
		file: "examples",
		files: [
			// The web's section editor is what it is about, and the app has not got one.
			{ from: "../../../example", exclude: ["08-diagram-authoring.md"] },
			{ from: "00-start-here.md" },
		],
	},
];
