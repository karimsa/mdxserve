// Generates the sample server's data. An ES module (.mts), for `import.meta.url`.
// (assets/generated/sample-server/, gitignored): the server's
// own procedures, called through `appRouter.createCaller` over a temporary copy of each root in
// sample-server/roots.ts, record every read answer the app asks for, and the paths in them are
// moved to `/sample/<root>`. run.js runs this with tsx before Metro and before the tests.
//
//   tsx scripts/sample-server/build.mts [--out <dir>] [--force]
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createCallerFactory, type ApiContext } from "@karimsa/mdxserve/src/api/trpc.js";
import { appRouter } from "@karimsa/mdxserve/src/api/router.js";
import { ApiSpecsService } from "@karimsa/mdxserve/src/api-specs/service.js";
import { generateSigningKey } from "@karimsa/mdxserve/src/auth/jwt.js";
import { AuthService } from "@karimsa/mdxserve/src/auth/service.js";
import { assetUrl } from "@karimsa/mdxserve/src/assets/url.js";
import { builtinRegistry } from "@karimsa/mdxserve/src/components/schema-registry.js";
import { DocCache } from "@karimsa/mdxserve/src/docs/doc-cache.js";
import { DocsService } from "@karimsa/mdxserve/src/docs/service.js";
import { documentResultSchema } from "@karimsa/mdxserve/src/docs/controller.js";
import { DOCUMENT_SCHEMA_VERSION } from "@karimsa/mdxserve/src/document/schema.js";
import { DocumentService } from "@karimsa/mdxserve/src/document/service.js";
import { folderListingSchema } from "@karimsa/mdxserve/src/listing/controller.js";
import { RootsService } from "@karimsa/mdxserve/src/roots/service.js";
import { SearchService } from "@karimsa/mdxserve/src/search/service.js";
import { ServerInfoService } from "@karimsa/mdxserve/src/server-info/service.js";
import { commentThreadSchema } from "@karimsa/mdxserve/src/comments/schema.js";
import { taskPlaces } from "../../src/document/tasks";
import { SAMPLE_ROOTS, type SampleRoot } from "../../sample-server/roots";

/** The generated files' own format; `src/sample-server/data.ts` refuses any other. */
const FORMAT = 1;
/** Where the relocated paths live: `/sample/<root name>/…`. */
const SAMPLE_BASE = "/sample";
/** Every copied file and folder gets this mtime, so a fresh checkout generates the same bytes. */
const FIXED_MTIME = new Date("2026-01-01T00:00:00Z");
/** The image types Metro bundles as assets. */
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "../..");
const repoRoot = path.resolve(appRoot, "../..");
const sampleDir = path.join(appRoot, "sample-server");
const defaultOut = path.join(appRoot, "assets/generated/sample-server");
const requireFromApp = createRequire(path.join(appRoot, "package.json"));

/**
 * What `getDocComments`, `getDocument`, `getFolderListing`, `getNodeSource` and
 * `getApiExplorer` answered.
 */
interface RootData {
	format: number;
	root: { name: string; dir: string };
	/** By folder path, without a trailing separator, as the app asks for it. */
	listings: Record<string, unknown>;
	documents: Record<string, unknown>;
	/** By document path, then by task owner id: the owner's source lines. */
	sources: Record<string, Record<string, string>>;
	comments: Record<string, unknown>;
	/** By document path, then by `ApiExplorer` block id: what `getApiExplorer` answered. */
	explorers: Record<string, Record<string, unknown>>;
	/** In tree order: what the phone's search index holds (`SearchService.corpus`). */
	search: unknown[];
}

function walk(dir: string, visit: (file: string) => void): void {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		visit(full);
		if (entry.isDirectory()) walk(full, visit);
	}
}

function copyRoot(root: SampleRoot, into: string): void {
	fs.mkdirSync(into, { recursive: true });
	for (const file of root.files) {
		if ("write" in file) {
			fs.writeFileSync(path.join(into, file.write), file.text());
			continue;
		}
		const { from, exclude = [], into: folder } = file;
		const source = path.resolve(sampleDir, from);
		if (fs.statSync(source).isDirectory()) {
			fs.cpSync(source, folder === undefined ? into : path.join(into, folder), {
				recursive: true,
				filter: (copied) => !exclude.includes(path.relative(source, copied)),
			});
		} else {
			fs.copyFileSync(source, path.join(into, path.basename(source)));
		}
	}
	walk(into, (file) => fs.utimesSync(file, FIXED_MTIME, FIXED_MTIME));
	fs.utimesSync(into, FIXED_MTIME, FIXED_MTIME);
}

/** Every string in `value`, deeply, passed through `map`. */
function mapStrings(value: unknown, map: (text: string) => string): unknown {
	if (typeof value === "string") return map(value);
	if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
	if (value !== null && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [map(key), mapStrings(item, map)]),
		);
	return value;
}

function eachString(value: unknown, visit: (text: string) => void): void {
	mapStrings(value, (text) => {
		visit(text);
		return text;
	});
}

const ASSET_URL = /\/__mdxserve\/getAsset\?([^#"\s)]*)/g;

/** `text` with `from` (the temporary folder) moved to `/sample`, in plain and `getAsset` paths. */
function relocate(text: string, from: string): string {
	const moved = text.replace(ASSET_URL, (match, query: string) => {
		const assetPath = new URLSearchParams(query).get("path");
		if (assetPath === null || !assetPath.startsWith(from)) return match;
		const params = new URLSearchParams({ path: SAMPLE_BASE + assetPath.slice(from.length) });
		return `/__mdxserve/getAsset?${params.toString()}`;
	});
	return moved.split(from).join(SAMPLE_BASE);
}

/** The ids of a tree's `ApiExplorer` blocks, deeply. */
function apiExplorerIds(node: unknown, into: string[] = []): string[] {
	if (Array.isArray(node)) {
		for (const child of node) apiExplorerIds(child, into);
		return into;
	}
	if (node === null || typeof node !== "object") return into;
	const record = node as Record<string, unknown>;
	if (record.type === "component" && record.name === "ApiExplorer" && typeof record.id === "string")
		into.push(record.id);
	for (const child of Object.values(record)) apiExplorerIds(child, into);
	return into;
}

/** The list items of a tree, deeply. */
function listItems(node: unknown, into: object[] = []): object[] {
	if (Array.isArray(node)) {
		for (const child of node) listItems(child, into);
		return into;
	}
	if (node === null || typeof node !== "object") return into;
	const record = node as Record<string, unknown>;
	if (record.type === "list" && Array.isArray(record.items))
		into.push(...(record.items as object[]));
	for (const child of Object.values(record)) listItems(child, into);
	return into;
}

const NO_COOKIES: ApiContext["cookies"] = {
	refreshToken: () => undefined,
	set: () => {},
	clear: () => {},
};

function versionOf(packageName: string): string {
	return (requireFromApp(`${packageName}/package.json`) as { version: string }).version;
}

async function recordRoots(tmp: string) {
	const dirs = SAMPLE_ROOTS.map((root) => path.join(tmp, root.name));
	SAMPLE_ROOTS.forEach((root, index) => copyRoot(root, dirs[index]));
	const roots = new RootsService(tmp, os.homedir(), dirs);
	const docCache = new DocCache();
	const search = new SearchService(docCache, new DocumentService(builtinRegistry, assetUrl));
	const serverVersion = versionOf("@karimsa/mdxserve");
	const mermaidVersion = versionOf("mermaid");
	const docs = new DocsService(roots, builtinRegistry);
	const context: ApiContext = {
		rootInfos: roots.list(),
		roots,
		registry: builtinRegistry,
		isLoopback: false,
		permissions: "full",
		docCache,
		search,
		docs,
		apiSpecs: new ApiSpecsService(roots, docs, builtinRegistry),
		serverInfo: new ServerInfoService(
			{
				id: "4d8f2a6e-1c3b-4e5f-9a7d-2b6c8e0f1a3d",
				name: "Sample server",
				version: serverVersion,
				permissions: "full",
				mermaidVersion,
				auth: "open",
			},
			undefined,
		),
		// The build reads every root as one paired device of a server that keeps no pairing on disk.
		auth: new AuthService({
			mode: "open",
			key: generateSigningKey(),
			pairedDevices: { load: () => [], save: () => {}, remove: () => {}, kids: () => [] },
			persistKey: async () => ({ kind: "ok" }),
		}),
		caller: {
			kind: "paired-device",
			pairedDeviceId: "SampleBuild",
			via: "header",
			expiresAt: Number.MAX_SAFE_INTEGER,
			pairedDeviceExpiresAt: Number.MAX_SAFE_INTEGER,
		},
		cookies: NO_COOKIES,
	};
	const api = createCallerFactory(appRouter)(context);
	const { roots: listed } = await api.listRoots();
	const corpus = search.corpus(context.rootInfos);

	const data = new Map<SampleRoot, RootData>();
	for (const [index, root] of SAMPLE_ROOTS.entries()) {
		const info = listed.find((candidate) => candidate.dir === dirs[index]);
		if (!info) throw new Error(`listRoots did not list ${root.name}`);
		const record: RootData = {
			format: FORMAT,
			root: { name: info.name, dir: info.dir },
			listings: {},
			documents: {},
			sources: {},
			comments: {},
			explorers: {},
			search: corpus.filter((entry) => entry.path.startsWith(info.dir + path.sep)),
		};
		const folders = [info.dir];
		for (let folder = folders.shift(); folder !== undefined; folder = folders.shift()) {
			const listing = folderListingSchema.parse(await api.getFolderListing({ path: folder }));
			record.listings[folder] = listing;
			for (const entry of listing.entries) {
				const entryPath = path.join(folder, entry.name);
				if (entry.isDir) folders.push(entryPath);
				if (!entry.isDoc) continue;
				const document = documentResultSchema.parse(
					await api.getDocument({ path: entryPath, highlight: true }),
				);
				record.documents[entryPath] = document;
				const comments = await api.getDocComments({ path: entryPath });
				for (const thread of comments.threads) commentThreadSchema.parse(thread);
				record.comments[entryPath] = comments;
				const places = taskPlaces(document.document as never);
				const owners = new Set<string>();
				for (const item of listItems(document.document.children)) {
					const place = places.get(item as never);
					if (place) owners.add(place.ownerId);
				}
				const sources: Record<string, string> = {};
				for (const owner of owners)
					sources[owner] = (await api.getNodeSource({ path: entryPath, id: owner })).markdown;
				if (owners.size > 0) record.sources[entryPath] = sources;
				const explorers: Record<string, unknown> = {};
				for (const id of apiExplorerIds(document.document.children))
					explorers[id] = await api.getApiExplorer({ path: entryPath, id });
				if (Object.keys(explorers).length > 0) record.explorers[entryPath] = explorers;
			}
		}
		data.set(root, record);
	}
	return { data, serverVersion, mermaidVersion };
}

/** The files the output depends on: the roots' files, this generator, and the code that parses. */
function inputHash(): string {
	const hash = crypto.createHash("sha256");
	const add = (file: string) => {
		hash.update(path.relative(repoRoot, file));
		hash.update("\0");
		hash.update(fs.readFileSync(file));
		hash.update("\0");
	};
	const addTree = (dir: string) =>
		walk(dir, (file) => {
			if (!file.includes(`${path.sep}node_modules${path.sep}`) && fs.statSync(file).isFile())
				add(file);
		});
	for (const root of SAMPLE_ROOTS)
		for (const file of root.files) {
			if ("write" in file) continue;
			const source = path.resolve(sampleDir, file.from);
			if (fs.statSync(source).isDirectory()) addTree(source);
			else add(source);
		}
	addTree(here);
	addTree(sampleDir);
	addTree(path.join(repoRoot, "packages/server/src"));
	for (const file of fs.readdirSync(path.join(repoRoot, "packages/shared")))
		if (file.endsWith(".ts")) add(path.join(repoRoot, "packages/shared", file));
	addTree(path.join(repoRoot, "packages/shared/builtins"));
	add(path.join(appRoot, "src/document/tasks.ts"));
	hash.update(versionOf("@karimsa/mdxserve"));
	hash.update(versionOf("mermaid"));
	return hash.digest("hex");
}

/** Writes the sample server's data into `out`. Skips the work when the inputs have not changed. */
export async function buildSampleServer(
	out = defaultOut,
	force = false,
): Promise<"built" | "fresh"> {
	const stamp = inputHash();
	const stampFile = path.join(out, ".stamp");
	if (!force && fs.existsSync(stampFile) && fs.readFileSync(stampFile, "utf8") === stamp)
		return "fresh";

	const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-sample-")));
	try {
		const { data, serverVersion, mermaidVersion } = await recordRoots(tmp);
		const images = new Map<string, string>();
		const files: Record<string, string> = {};
		for (const [root, record] of data) {
			eachString(record, (text) => {
				for (const match of text.matchAll(ASSET_URL)) {
					const assetPath = new URLSearchParams(match[1]).get("path");
					if (
						assetPath?.startsWith(tmp + path.sep) &&
						IMAGE.test(assetPath) &&
						fs.existsSync(assetPath)
					)
						images.set(SAMPLE_BASE + assetPath.slice(tmp.length), assetPath);
				}
			});
			const moved = mapStrings(record, (text) => relocate(text, tmp));
			// No path of this machine may reach the bundle (S14).
			eachString(moved, (text) => {
				for (const forbidden of [
					tmp,
					os.tmpdir(),
					fs.realpathSync(os.tmpdir()),
					repoRoot,
					os.homedir(),
				])
					if (text.includes(forbidden))
						throw new Error(`Generated data names a local path: ${text}`);
			});
			files[`${root.file}.json`] = JSON.stringify(moved);
		}
		const edition = crypto.createHash("sha256");
		edition.update(String(FORMAT));
		for (const name of Object.keys(files).sort()) edition.update(name).update(files[name]);
		const manifest = {
			format: FORMAT,
			treeSchemaVersion: DOCUMENT_SCHEMA_VERSION,
			serverVersion,
			mermaidVersion,
			edition: `sha256:${edition.digest("hex")}`,
			roots: SAMPLE_ROOTS.map((root) => ({
				name: root.name,
				file: root.file,
				development: root.development === true,
			})),
		};
		const lines = [...images.keys()]
			.sort()
			.map(
				(sample) =>
					`\t${JSON.stringify(sample)}: require(${JSON.stringify(`./files${sample.slice(SAMPLE_BASE.length)}`)}),`,
			);
		const assets = `// Generated by scripts/sample-server/build.mts.\nmodule.exports = {\n${lines.join("\n")}\n};\n`;

		fs.rmSync(out, { recursive: true, force: true });
		fs.mkdirSync(out, { recursive: true });
		for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(out, name), text);
		fs.writeFileSync(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, "\t")}\n`);
		fs.writeFileSync(path.join(out, "assets.js"), assets);
		for (const [sample, source] of images) {
			const target = path.join(out, "files", sample.slice(SAMPLE_BASE.length));
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.copyFileSync(source, target);
		}
		fs.writeFileSync(stampFile, stamp);
		return "built";
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2);
	const outAt = args.indexOf("--out");
	const out = outAt === -1 ? defaultOut : path.resolve(args[outAt + 1]);
	buildSampleServer(out, args.includes("--force")).then(
		(result) => {
			if (result === "built")
				console.log(`Sample server data written to ${path.relative(process.cwd(), out) || "."}`);
		},
		(error: unknown) => {
			console.error(error);
			process.exit(1);
		},
	);
}
