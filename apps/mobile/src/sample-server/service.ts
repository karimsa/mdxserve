import type { RouterOutputs } from "@mdxserve/client/local-api";
import { CELL_ANCHOR_VERSION } from "@mdxserve/shared/cell-anchor";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { SampleData, SampleRoot } from "./data";
import { SAMPLE_SERVER_ID, SAMPLE_SERVER_NAME } from "./identity";
import { SampleSearch } from "./search";

type NotFound = { kind: "not-found"; message: string };
type Found<Value> = { kind: "ok"; value: Value } | NotFound;

const NOT_FOUND: NotFound = { kind: "not-found", message: "Not found" };

/** A path as the sample keys it: without a trailing separator. */
function keyOf(path: string): string {
	return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/**
 * The sample server's answers: what the generator recorded from the server's own procedures,
 * looked up by path. Business rules for the sample live here; `controller.ts` maps a result's
 * `kind` to the failure the server would send.
 */
export class SampleServer {
	private readonly rootOf = new Map<string, SampleRoot>();
	private readonly search: SampleSearch;

	constructor(private readonly data: SampleData) {
		for (const root of data.roots) {
			for (const path of Object.keys(root.listings)) this.rootOf.set(path, root);
			for (const path of Object.keys(root.documents)) this.rootOf.set(path, root);
		}
		this.search = new SampleSearch(data.roots.flatMap((root) => root.search));
	}

	info(): ServerInfo {
		const { manifest } = this.data;
		return {
			id: SAMPLE_SERVER_ID,
			name: SAMPLE_SERVER_NAME,
			version: manifest.serverVersion,
			// Restricted until its writes are kept on the phone, so no write control shows yet.
			permissions: "restricted",
			mermaidVersion: manifest.mermaidVersion,
			treeSchemaVersion: manifest.treeSchemaVersion,
			tailnetUrls: [],
			auth: "none",
			cellAnchors: CELL_ANCHOR_VERSION,
		};
	}

	roots(): RouterOutputs["listRoots"] {
		return { roots: this.data.roots.map((root) => root.root) };
	}

	listing(path: string): Found<RouterOutputs["getFolderListing"]> {
		const key = keyOf(path);
		const listing = this.rootOf.get(key)?.listings[key];
		return listing ? { kind: "ok", value: listing } : NOT_FOUND;
	}

	document(path: string): Found<RouterOutputs["getDocument"]> {
		const key = keyOf(path);
		const document = this.rootOf.get(key)?.documents[key];
		return document ? { kind: "ok", value: document } : NOT_FOUND;
	}

	/** The source lines of a node that owns a task box: the only nodes the app asks for. */
	nodeSource(path: string, id: string): Found<RouterOutputs["getNodeSource"]> {
		const key = keyOf(path);
		const root = this.rootOf.get(key);
		const document = root?.documents[key];
		const markdown = root?.sources[key]?.[id];
		if (!document || markdown === undefined) return NOT_FOUND;
		return { kind: "ok", value: { markdown, version: document.version } };
	}

	comments(path: string): Found<RouterOutputs["getDocComments"]> {
		const key = keyOf(path);
		const comments = this.rootOf.get(key)?.comments[key];
		return comments ? { kind: "ok", value: comments } : NOT_FOUND;
	}

	searchDocs(query: string): RouterOutputs["searchDocs"] {
		return { results: this.search.search(query) };
	}
}
