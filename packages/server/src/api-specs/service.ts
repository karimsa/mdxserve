import fsp from "node:fs/promises";
import path from "node:path";
import { apiExplorerProps } from "@mdxserve/shared/builtins/api-explorer";
import type { Registry } from "../components/registry.js";
import type { DocsService } from "../docs/service.js";
import type { BlockNode, ComponentNode, DocumentTree } from "../document/schema.js";
import { DocumentService } from "../document/service.js";
import { assetUrl } from "../assets/url.js";
import { segmentsAllowed } from "../assets/service.js";
import { resolveRoot } from "../roots/paths.js";
import { isDocFile } from "../roots/servable.js";
import { rootInfoFor, type RootInfo } from "../roots/root-info.js";
import { toPosix } from "../infra/paths.js";
import { DescriptionParser } from "./descriptions.js";
import { checkConvention, conventionMessage, type ConventionReport } from "./convention.js";
import { diffModels } from "./diff.js";
import { detectFormat, parseSpecText } from "./formats/detect.js";
import {
	externalRefFiles,
	parseOpenApi,
	type Describe,
	type SpecFiles,
} from "./formats/openapi.js";
import { commitOf, processGitRunner, readBlob, repositoryOf, type GitRunner } from "./git.js";
import type { ApiExplorerResult, ApiModel, InterfaceType, SpecUnavailableReason } from "./model.js";
import { MAX_SPEC_BYTES, readSpecFile, resolveWritten, splitBefore, within } from "./source.js";

/** The diagnostics a document gets for its `ApiExplorer` blocks; `mdxserve validate` reports them. */
export const API_SPEC_DIAGNOSTIC_CODES = [
	"api-spec-missing",
	"api-spec-too-large",
	"api-spec-unparseable",
	"api-spec-unsupported",
	"api-before-unavailable",
	"api-spec-convention",
] as const;

export interface ApiSpecDiagnostic {
	severity: "error" | "warning";
	code: (typeof API_SPEC_DIAGNOSTIC_CODES)[number];
	message: string;
	/** The `id` of the `ApiExplorer` block it concerns. */
	blockId: string;
	prop: "spec" | "before";
}

export type ExploreResult =
	| ApiExplorerResult
	/** The document itself, as `DocsService.readDocument` answers. */
	| { kind: "not-found"; message: string }
	| { kind: "too-large" };

/**
 * Why a spec could not be read: a reason kind and the words that say why. `why`
 * names no file: the message around it names the file as the author wrote it,
 * and it reaches paired devices, which must never learn a root's place on disk.
 */
interface Failure {
	kind: "failed";
	reason: SpecUnavailableReason;
	why: string;
}

/** A spec read: its model and, for a code interface, what it does against the convention (TS14). */
type Loaded = { kind: "ok"; model: ApiModel; convention: ConventionReport | null } | Failure;

/** A file a cached spec was read from, or found missing at (`size` -1). */
interface FileStamp {
	abs: string;
	size: number;
	mtimeMs: number;
}

interface BlockProps {
	spec: string | undefined;
	/** `http` when missing or not one of its values: the prop check reports it, the block is still drawn (TS2). */
	interfaceType: InterfaceType;
	/** A string as written, null for `{null}`, undefined when omitted. */
	before: string | null | undefined;
}

interface LoadedBefore {
	/** Whether the author wrote `before`, as opposed to the default `@HEAD` (S5). */
	given: boolean;
	label: string;
	outcome: Loaded;
}

interface LoadedBlock {
	spec: Loaded;
	before: LoadedBefore | null;
}

/** More files than a spec's `$ref`s ever name; past it a `$ref` to a further file is `any`. */
const MAX_SPEC_FILES = 64;
/** Parsed specs kept per cache; the oldest is dropped past it. */
const MAX_CACHED_SPECS = 64;

function remember<Value>(cache: Map<string, Value>, key: string, value: Value): void {
	cache.delete(key);
	cache.set(key, value);
	if (cache.size > MAX_CACHED_SPECS) cache.delete(cache.keys().next().value as string);
}

function failed(reason: SpecUnavailableReason, why: string): Failure {
	return { kind: "failed", reason, why };
}

/** Each `ApiExplorer` node of a document tree, wherever it sits. */
function apiExplorerBlocks(tree: DocumentTree): ComponentNode[] {
	const found: ComponentNode[] = [];
	const visit = (node: unknown) => {
		if (typeof node !== "object" || node === null) return;
		const record = node as Record<string, unknown>;
		if (record.type === "component" && record.name === "ApiExplorer")
			found.push(node as ComponentNode);
		for (const key of ["children", "items", "tabs"])
			if (Array.isArray(record[key])) for (const child of record[key]) visit(child);
	};
	for (const node of tree.children as BlockNode[]) visit(node);
	return found;
}

function propsOf(block: ComponentNode): BlockProps {
	const { spec, before, interfaceType } = block.props;
	const checked = apiExplorerProps.shape.interfaceType.safeParse(interfaceType);
	return {
		spec: typeof spec === "string" && spec !== "" ? spec : undefined,
		interfaceType: checked.success ? checked.data : "http",
		before: typeof before === "string" || before === null ? before : undefined,
	};
}

function subject(prop: "spec" | "before", written: string): string {
	return prop === "spec" ? `The spec "${written}"` : `The before spec "${written}"`;
}

/**
 * Reads the specs an `ApiExplorer` block names, turns them into the neutral
 * model, compares them and answers `getApiExplorer` and the document's spec
 * diagnostics. Per-process state: it owns the parsed-spec cache and the index
 * of which documents name which spec files (for live updates, S25).
 *
 * The cache holds a spec read from disk under its path, checked against the
 * size and modified time of every file it was read from, and a spec read
 * from git under the commit it was read at, which never changes; a ref is
 * resolved to its commit on every load, so a moved ref is seen without a
 * watcher.
 */
export class ApiSpecsService {
	private readonly fileCache = new Map<string, { stamps: FileStamp[]; outcome: Loaded }>();
	private readonly gitCache = new Map<string, Loaded>();
	/** Each document's blocks, by `id`, and the files each one read or named. */
	private readonly named = new Map<string, Map<string, Set<string>>>();
	private readonly documentParser: DocumentService;

	constructor(
		private readonly roots: { list(): RootInfo[] },
		private readonly docs: Pick<DocsService, "locateDocument" | "readDocument">,
		registry: Registry,
		private readonly git: GitRunner = processGitRunner(),
	) {
		this.documentParser = new DocumentService(registry, assetUrl);
	}

	/**
	 * `getApiExplorer`: read the document at `docPath`, find its `ApiExplorer`
	 * with `id`, and load and compare what that block names (S23, S24). The
	 * caller never names a file.
	 */
	async explore(docPath: string, id: string, restrictedPaths: boolean): Promise<ExploreResult> {
		const located = await this.docs.locateDocument(docPath, restrictedPaths);
		if (located.kind === "not-found") {
			this.named.delete(path.resolve(docPath));
			return located;
		}
		if (located.kind === "too-large") return { kind: "too-large" };
		const read = await this.docs.readDocument(docPath, restrictedPaths);
		if (read.kind === "not-found") this.named.delete(located.abs);
		if (read.kind !== "ok") return read;
		const blocks = apiExplorerBlocks(read.document);
		this.forgetBlocksOtherThan(located.abs, blocks);
		const block = blocks.find((candidate) => candidate.id === id);
		if (!block) return { kind: "no-block" };

		const props = propsOf(block);
		const loaded = await this.loadBlock(
			located.abs,
			id,
			props,
			props.interfaceType,
			restrictedPaths,
		);
		if (loaded.spec.kind === "failed")
			return {
				kind: "spec-unavailable",
				reason: loaded.spec.reason,
				message: `${subject("spec", props.spec ?? "")} cannot be shown: ${loaded.spec.why}.`,
			};
		const spec = loaded.spec.model;
		const plain = {
			kind: "ok" as const,
			spec,
			before: null,
			beforeLabel: null,
			differences: null,
			operations: null,
		};
		const before = loaded.before;
		if (before === null || before.outcome.kind === "failed") return plain;
		const { differences, operations } = diffModels(before.outcome.model, spec);
		// The default before spec equal to the spec is no comparison at all (S6); a given one is (S7).
		if (!before.given && differences.length === 0) return plain;
		return {
			kind: "ok",
			spec,
			before: before.outcome.model,
			beforeLabel: before.label,
			differences,
			operations,
		};
	}

	/**
	 * The diagnostics for every `ApiExplorer` in `tree`, the document at
	 * `docAbs`, with the same cache `explore` uses. The default before spec
	 * never raises one (S16).
	 */
	async checkDocument(
		docAbs: string,
		tree: DocumentTree,
		restrictedPaths = false,
	): Promise<ApiSpecDiagnostic[]> {
		const diagnostics: ApiSpecDiagnostic[] = [];
		const blocks = apiExplorerBlocks(tree);
		this.forgetBlocksOtherThan(docAbs, blocks);
		for (const block of blocks) {
			if (block.id === null) continue;
			const props = propsOf(block);
			if (props.spec === undefined) continue; // The prop check already reports a missing `spec`.
			const loaded = await this.loadBlock(
				docAbs,
				block.id,
				props,
				props.interfaceType,
				restrictedPaths,
			);
			if (loaded.spec.kind === "failed") {
				diagnostics.push({
					severity: "error",
					code: specCode(loaded.spec.reason),
					message: `${subject("spec", props.spec)} of <ApiExplorer id="${block.id}"> cannot be shown: ${loaded.spec.why}. The block draws an error in its place.`,
					blockId: block.id,
					prop: "spec",
				});
			} else {
				// Only the spec's own convention is checked: the before spec is history (TS14).
				const convention = loaded.spec.convention && conventionMessage(loaded.spec.convention);
				if (convention !== null)
					diagnostics.push({
						severity: "warning",
						code: "api-spec-convention",
						message: `${subject("spec", props.spec)} of <ApiExplorer id="${block.id}" interfaceType="code"> does not follow the code interface convention; what it does not fit is drawn from the file as written. ${convention}`,
						blockId: block.id,
						prop: "spec",
					});
			}
			const before = loaded.before;
			if (before?.given && before.outcome.kind === "failed") {
				const tooLarge = before.outcome.reason === "too-large";
				diagnostics.push({
					severity: tooLarge ? "error" : "warning",
					code: tooLarge ? "api-spec-too-large" : "api-before-unavailable",
					message: `${subject("before", before.label)} of <ApiExplorer id="${block.id}"> cannot be read: ${before.outcome.why}. The explorer is drawn with no before spec.`,
					blockId: block.id,
					prop: "before",
				});
			}
		}
		return diagnostics;
	}

	/**
	 * The documents (as the absolute paths their live update rooms are named
	 * by) whose blocks named or read `changedPath` when last loaded (S25).
	 */
	documentsNaming(changedPath: string): string[] {
		const documents: string[] = [];
		for (const [document, blocks] of this.named)
			for (const files of blocks.values())
				if (files.has(changedPath)) {
					documents.push(document);
					break;
				}
		return documents;
	}

	/** Drop what the index holds for blocks `docAbs` no longer has, and the document once it has none. */
	private forgetBlocksOtherThan(docAbs: string, present: ComponentNode[]): void {
		const known = this.named.get(docAbs);
		if (!known) return;
		const ids = new Set(present.map((block) => block.id));
		for (const id of known.keys()) if (!ids.has(id)) known.delete(id);
		if (known.size === 0) this.named.delete(docAbs);
	}

	private rootOf(docAbs: string): RootInfo | undefined {
		const infos = this.roots.list();
		const hit = resolveRoot(
			infos.map((info) => info.dir),
			docAbs,
		);
		return hit ? rootInfoFor(infos, hit.root) : undefined;
	}

	private async loadBlock(
		docAbs: string,
		blockId: string,
		props: BlockProps,
		interfaceType: InterfaceType,
		restrictedPaths: boolean,
	): Promise<LoadedBlock> {
		const touched = new Set<string>();
		try {
			const root = this.rootOf(docAbs);
			if (props.spec === undefined)
				return { spec: failed("missing", "the block names no spec"), before: null };
			const specAbs = resolveWritten(docAbs, props.spec);
			touched.add(specAbs);
			if (!root)
				return {
					spec: failed("outside-root", "it is outside every mounted root"),
					before: null,
				};
			const spec = await this.loadFile(root, specAbs, "s", interfaceType, restrictedPaths, touched);
			if (spec.kind === "failed") return { spec, before: null };
			// The before spec is read as the same kind of interface (TS4).
			const before = await this.loadBefore(
				root,
				docAbs,
				props,
				specAbs,
				interfaceType,
				restrictedPaths,
				touched,
			);
			return { spec, before };
		} finally {
			let blocks = this.named.get(docAbs);
			if (!blocks) this.named.set(docAbs, (blocks = new Map()));
			blocks.set(blockId, touched);
		}
	}

	private async loadBefore(
		root: RootInfo,
		docAbs: string,
		props: BlockProps,
		specAbs: string,
		interfaceType: InterfaceType,
		restrictedPaths: boolean,
		touched: Set<string>,
	): Promise<LoadedBefore | null> {
		if (props.before === null) return null;
		if (props.before === undefined) {
			const label = `${(props.spec ?? "").replace(/^\.\//, "")}@HEAD`;
			return {
				given: false,
				label,
				outcome: await this.loadAtRef(root, specAbs, "HEAD", interfaceType, restrictedPaths),
			};
		}
		const wholeAbs = resolveWritten(docAbs, props.before);
		const wholeExists = await fsp.lstat(wholeAbs).then(
			() => true,
			() => false,
		);
		const { path: written, ref } = splitBefore(props.before, wholeExists);
		const beforeAbs = resolveWritten(docAbs, written);
		let outcome: Loaded;
		if (ref === null) {
			touched.add(beforeAbs);
			outcome = await this.loadFile(root, beforeAbs, "b", interfaceType, restrictedPaths, touched);
		} else {
			outcome = await this.loadAtRef(root, beforeAbs, ref, interfaceType, restrictedPaths);
		}
		return { given: true, label: props.before, outcome };
	}

	private describer(side: string, toFilePath: (fileId: string) => string): Describe {
		const parser = new DescriptionParser(this.documentParser, side);
		return (markdown, fileId) => parser.parse(markdown, toFilePath(fileId));
	}

	/** A spec read from disk, with every file its `$ref`s name (S11, S12, S17). */
	private async loadFile(
		root: RootInfo,
		mainAbs: string,
		side: "s" | "b",
		interfaceType: InterfaceType,
		restrictedPaths: boolean,
		touched: Set<string>,
	): Promise<Loaded> {
		// One file can be read both ways, so the interface type is part of the key.
		const key = [side, interfaceType, restrictedPaths, mainAbs].join("\u0000");
		const cached = this.fileCache.get(key);
		if (cached && (await stampsHold(cached.stamps))) {
			for (const stamp of cached.stamps) touched.add(stamp.abs);
			return cached.outcome;
		}

		const main = await readSpecFile(root, mainAbs, restrictedPaths);
		if (main.kind !== "ok") return failed(main.kind, main.message);
		touched.add(main.abs);
		const stamps: FileStamp[] = [{ abs: main.abs, size: main.size, mtimeMs: main.mtimeMs }];
		const resolveOnDisk = (from: string, written: string) =>
			path.resolve(path.dirname(from), written.split("/").join(path.sep));
		const reading = { side, interfaceType };
		const outcome = await this.modelOf(
			mainAbs,
			main.text,
			reading,
			resolveOnDisk,
			async (fileId) => {
				touched.add(fileId);
				const read = await readSpecFile(root, fileId, restrictedPaths);
				if (read.kind !== "ok") {
					// Kept, so the spec is read again once the file appears.
					stamps.push({ abs: fileId, size: -1, mtimeMs: -1 });
					return undefined;
				}
				touched.add(read.abs);
				stamps.push({ abs: read.abs, size: read.size, mtimeMs: read.mtimeMs });
				return read.text;
			},
		);
		remember(this.fileCache, key, { stamps, outcome });
		return outcome;
	}

	/** A spec read from git at `ref` (S13). Never cached under the ref, only under the commit it names. */
	private async loadAtRef(
		root: RootInfo,
		abs: string,
		ref: string,
		interfaceType: InterfaceType,
		restrictedPaths: boolean,
	): Promise<Loaded> {
		if (!within(root.dir, abs)) return failed("outside-root", "it is outside the document's root");
		const repository = await repositoryOf(this.git, root.dir);
		if (repository.kind === "failed") return failed("missing", repository.message);
		const commit = await commitOf(this.git, repository.top, ref);
		if (commit.kind === "failed") return failed("missing", commit.message);
		const { top } = repository;
		const relative = toPosix(path.relative(top, abs));
		const key = [interfaceType, restrictedPaths, top, commit.commit, relative].join("\u0000");
		const cached = this.gitCache.get(key);
		if (cached) return cached;

		const rootRelative = toPosix(path.relative(top, root.dir));
		const allowed = (fileId: string) => {
			const insideRoot =
				rootRelative === "" || fileId === rootRelative || fileId.startsWith(`${rootRelative}/`);
			return (
				insideRoot &&
				!fileId.startsWith("../") &&
				!isDocFile(fileId) &&
				segmentsAllowed(fileId.split("/").join(path.sep), restrictedPaths)
			);
		};
		const read = async (fileId: string): Promise<{ kind: "ok"; text: string } | Failure> => {
			if (!allowed(fileId)) return failed("outside-root", "it is not a file the server may read");
			const blob = await readBlob(this.git, top, commit.commit, fileId, MAX_SPEC_BYTES);
			if (blob.kind === "too-large")
				return failed(
					"too-large",
					`it is ${(blob.size / 1024 / 1024).toFixed(1)} MB at ${ref}, over the 5 MB limit`,
				);
			if (blob.kind === "failed") return failed("missing", blob.message);
			return { kind: "ok", text: blob.text };
		};
		const main = await read(relative);
		if (main.kind === "failed") return main;
		const resolveInRepository = (from: string, written: string) =>
			path.posix.normalize(path.posix.join(path.posix.dirname(from), written));
		const outcome = await this.modelOf(
			relative,
			main.text,
			{ side: "b", interfaceType },
			resolveInRepository,
			async (fileId) => {
				const external = await read(fileId);
				return external.kind === "ok" ? external.text : undefined;
			},
			(fileId) => path.join(top, fileId),
		);
		remember(this.gitCache, key, outcome);
		return outcome;
	}

	/**
	 * Parse a spec's main file, read every file its `$ref`s name (breadth
	 * first, at most `MAX_SPEC_FILES`) and turn the lot into the model. A file
	 * that cannot be read leaves its `$ref`s `any`.
	 */
	private async modelOf(
		mainId: string,
		text: string,
		{ side, interfaceType }: { side: "s" | "b"; interfaceType: InterfaceType },
		resolve: (from: string, written: string) => string,
		readExternal: (fileId: string) => Promise<string | undefined>,
		toFilePath: (fileId: string) => string = (fileId) => fileId,
	): Promise<Loaded> {
		const parsed = parseSpecText(text);
		if (parsed.kind === "unparseable") return failed("unparseable", parsed.message);
		const detected = detectFormat(parsed.value);
		if (detected.kind === "unparseable") return failed("unparseable", detected.message);
		if (detected.kind === "unsupported") return failed("unsupported-format", detected.message);

		const resolveWrittenRef = (from: string, written: string) =>
			resolve(from, decodeWritten(written));
		const files = new Map<string, unknown>([[mainId, parsed.value]]);
		const queue: [string, unknown][] = [[mainId, parsed.value]];
		const attempted = new Set<string>([mainId]);
		while (queue.length > 0) {
			const [fromId, value] = queue.shift() as [string, unknown];
			for (const written of externalRefFiles(value)) {
				const fileId = resolveWrittenRef(fromId, written);
				if (attempted.has(fileId) || attempted.size >= MAX_SPEC_FILES) continue;
				attempted.add(fileId);
				const externalText = await readExternal(fileId);
				if (externalText === undefined) continue;
				const external = parseSpecText(externalText);
				if (external.kind !== "ok") continue;
				files.set(fileId, external.value);
				queue.push([fileId, external.value]);
			}
		}
		const spec: SpecFiles = { main: mainId, files, resolve: resolveWrittenRef };
		try {
			const read = parseOpenApi(spec, this.describer(side, toFilePath), interfaceType);
			return {
				kind: "ok",
				model: read.model,
				convention: read.convention && checkConvention(read.convention),
			};
		} catch (error) {
			// The parser reads any shape of JSON without throwing; this is a last guard.
			const reason = error instanceof Error ? error.message : String(error);
			return failed("unparseable", reason);
		}
	}
}

function decodeWritten(written: string): string {
	return written
		.split("/")
		.map((segment) => {
			try {
				return decodeURIComponent(segment);
			} catch {
				return segment;
			}
		})
		.join("/");
}

async function stampsHold(stamps: FileStamp[]): Promise<boolean> {
	for (const stamp of stamps) {
		const stat = await fsp.stat(stamp.abs).catch(() => null);
		if (
			stat === null ? stamp.size !== -1 : stat.size !== stamp.size || stat.mtimeMs !== stamp.mtimeMs
		)
			return false;
	}
	return true;
}

function specCode(reason: Failure["reason"]): ApiSpecDiagnostic["code"] {
	switch (reason) {
		case "missing":
		case "outside-root":
			return "api-spec-missing";
		case "too-large":
			return "api-spec-too-large";
		case "unparseable":
			return "api-spec-unparseable";
		case "unsupported-format":
			return "api-spec-unsupported";
		default: {
			const exhaustive: never = reason;
			throw new Error(`Unhandled reason: ${String(exhaustive)}`);
		}
	}
}
