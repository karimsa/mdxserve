import type { RouterOutputs } from "@mdxserve/client/local-api";
import type { ClassifiedLines } from "@mdxserve/shared/search";

/**
 * The sample server's data, generated from the examples by scripts/sample-server/build.mts into
 * assets/generated/sample-server/ (gitignored). It is required when the sample is first used,
 * never at import, so the app does not load it while the server list holds no sample (S25).
 */

/** The generated files' format this app reads; the generator writes it into the manifest. */
const SAMPLE_DATA_FORMAT = 1;

interface SampleManifest {
	format: number;
	treeSchemaVersion: number;
	serverVersion: string;
	mermaidVersion: string;
	edition: string;
	roots: { name: string; file: string; development: boolean }[];
}

/** What the index reads of one document (`SearchService.corpus` on the server). */
export interface CorpusEntry {
	path: string;
	label: string;
	title: string;
	classified: ClassifiedLines;
	/** By body line: the section or tab a hit on that line targets. */
	targets: (string | null)[];
}

/** One root's recorded answers, keyed by path. */
export interface SampleRoot {
	format: number;
	root: { name: string; dir: string };
	/** By folder path without a trailing `/`. */
	listings: Record<string, RouterOutputs["getFolderListing"]>;
	documents: Record<string, RouterOutputs["getDocument"]>;
	/** By document, then by task owner id: the owner's source lines. */
	sources: Record<string, Record<string, string>>;
	comments: Record<string, RouterOutputs["getDocComments"]>;
	/** By document, then by `ApiExplorer` block id: what the block shows. */
	explorers: Record<string, Record<string, RouterOutputs["getApiExplorer"]>>;
	search: CorpusEntry[];
}

export interface SampleData {
	manifest: SampleManifest;
	roots: SampleRoot[];
}

/**
 * Reads the generated files. Metro bundles what `require` names, so each root's file is named
 * here; a development root is behind the release variant check, which Metro folds, so a release
 * bundle never holds it (S15).
 */
export function loadSampleData(): SampleData {
	const manifest = require("../../assets/generated/sample-server/manifest.json") as SampleManifest;
	if (manifest.format !== SAMPLE_DATA_FORMAT)
		throw new Error(
			`The sample server's data is format ${manifest.format}; this app reads ${SAMPLE_DATA_FORMAT}.`,
		);
	const roots = [require("../../assets/generated/sample-server/examples.json") as SampleRoot];
	// Metro inlines the variant and folds this, so a release bundle never requires the checks.
	const checks =
		process.env.EXPO_PUBLIC_APP_VARIANT === "release"
			? null
			: (require("../../assets/generated/sample-server/checks.json") as SampleRoot);
	if (checks) roots.push(checks);
	return { manifest, roots };
}
