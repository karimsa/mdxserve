import type {
	ApiModel,
	Difference,
	Operation,
	OperationPart,
	OperationVerdict,
	ShapeNode,
} from "./model";
import type { LineMark } from "./lines";

/** One row of the explorer: an operation of the spec, or one only the before spec has. */
export interface ExplorerOperation {
	key: string;
	/** The spec's operation; for a removed one, the before spec's. */
	operation: Operation;
	/** The before spec's operation of the same key, when there is a before spec that has it. */
	previous: Operation | null;
	/** Null without a before spec. */
	verdict: OperationVerdict | null;
}

/**
 * The spec's operations in its order, then those only the before spec has (removed), each with
 * its verdict. Without a before spec, the spec's operations with no verdict.
 */
export function listOperations(
	spec: ApiModel,
	before: ApiModel | null,
	verdicts: readonly OperationVerdict[] | null,
): ExplorerOperation[] {
	const verdictOf = new Map((verdicts ?? []).map((verdict) => [verdict.operation, verdict]));
	const previousOf = new Map(
		(before?.operations ?? []).map((operation) => [operation.key, operation]),
	);
	const inSpec = new Set(spec.operations.map((operation) => operation.key));
	const rows: ExplorerOperation[] = spec.operations.map((operation) => ({
		key: operation.key,
		operation,
		previous: previousOf.get(operation.key) ?? null,
		verdict: before ? (verdictOf.get(operation.key) ?? sameVerdict(operation.key)) : null,
	}));
	for (const operation of before?.operations ?? []) {
		if (inSpec.has(operation.key)) continue;
		rows.push({
			key: operation.key,
			operation,
			previous: operation,
			verdict: verdictOf.get(operation.key) ?? {
				operation: operation.key,
				status: "removed",
				breaksExistingClients: true,
				needsNewServer: false,
			},
		});
	}
	return rows;
}

function sameVerdict(key: string): OperationVerdict {
	return { operation: key, status: "same", breaksExistingClients: false, needsNewServer: false };
}

/** Whether an operation differs between the two specs. Without a before spec, none does. */
export function differs(row: ExplorerOperation): boolean {
	return row.verdict !== null && row.verdict.status !== "same";
}

/**
 * Whether the two specs' versions tell them apart. A spec compared with its last commit (S5)
 * usually has the version it had, and then the two are named in words, never both by the one
 * version.
 */
export function versionsDiffer(spec: ApiModel, before: ApiModel | null): boolean {
	return before !== null && before.version !== spec.version;
}

export interface OperationFilter {
	/**
	 * Matched, case ignored, against method, path and summary, and a code interface's method name
	 * and service; every word must match.
	 */
	text: string;
	/** Joined with "or"; none chosen means every tag. */
	tags: readonly string[];
	/** Only operations that differ. */
	changedOnly: boolean;
}

function matchesText(row: ExplorerOperation, text: string): boolean {
	const words = text.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return true;
	const { method, path, summary, name, service } = row.operation;
	const haystack = [method, path, summary ?? "", name ?? "", service ?? ""].join(" ").toLowerCase();
	return words.every((word) => haystack.includes(word));
}

/** The operations the toolbar's filter, chosen tags and "Changed only" leave. */
export function filterOperations(
	rows: readonly ExplorerOperation[],
	filter: OperationFilter,
): ExplorerOperation[] {
	return rows.filter(
		(row) =>
			(!filter.changedOnly || differs(row)) &&
			(filter.tags.length === 0 || row.operation.tags.some((tag) => filter.tags.includes(tag))) &&
			matchesText(row, filter.text),
	);
}

/** The group an operation with no tag is listed under. */
const UNTAGGED = "Other";

export interface TagGroup {
	name: string;
	description: Operation["description"];
	/** A code interface's service's kind (TS29); null in `http` and for a service with none. */
	kind: ApiModel["tags"][number]["kind"];
	operations: ExplorerOperation[];
}

/**
 * The spec's tags in its order, then any an operation names that the spec does not declare,
 * then the untagged operations: each with its operations among `rows`. An operation with two
 * tags is in both groups. Groups with no operation are left out.
 */
export function groupByTag(
	spec: ApiModel,
	before: ApiModel | null,
	rows: readonly ExplorerOperation[],
): TagGroup[] {
	return allTags(spec, before)
		.map((tag) => ({
			name: tag.name,
			description: tag.description,
			kind: tag.kind,
			operations: rows.filter((row) =>
				tag.name === UNTAGGED && !tag.declared
					? row.operation.tags.length === 0
					: row.operation.tags.includes(tag.name),
			),
		}))
		.filter((group) => group.operations.length > 0);
}

interface TagInfo {
	name: string;
	description: Operation["description"];
	kind: TagGroup["kind"];
	declared: boolean;
}

function allTags(spec: ApiModel, before: ApiModel | null): TagInfo[] {
	const tags: TagInfo[] = [];
	const seen = new Set<string>();
	const add = (tag: TagInfo) => {
		if (seen.has(tag.name)) return;
		seen.add(tag.name);
		tags.push(tag);
	};
	for (const tag of [...spec.tags, ...(before?.tags ?? [])]) add({ ...tag, declared: true });
	const operations = [...spec.operations, ...(before?.operations ?? [])];
	for (const operation of operations)
		for (const tag of operation.tags)
			add({ name: tag, description: null, kind: null, declared: false });
	if (operations.some((operation) => operation.tags.length === 0))
		add({ name: UNTAGGED, description: null, kind: null, declared: false });
	return tags;
}

/** The tag chips: every tag an operation has, with how many of `rows` have it. */
export function tagChips(
	spec: ApiModel,
	before: ApiModel | null,
	rows: readonly ExplorerOperation[],
): Array<{ name: string; count: number }> {
	return allTags(spec, before)
		.filter((tag) => !(tag.name === UNTAGGED && !tag.declared))
		.map((tag) => ({
			name: tag.name,
			count: rows.filter((row) => row.operation.tags.includes(tag.name)).length,
		}))
		.filter((chip) => chip.count > 0 || spec.tags.some((tag) => tag.name === chip.name));
}

export interface DifferenceCounts {
	added: number;
	removed: number;
	changed: number;
	/** Operations a client built for the before spec fails on against the spec. */
	breakExistingClients: number;
	/** Operations a client built for the spec fails on against the before spec. */
	needNewServer: number;
}

/** The header's counts, from the verdicts (S28, S36): each operation counted once. */
export function differenceCounts(verdicts: readonly OperationVerdict[]): DifferenceCounts {
	const counts: DifferenceCounts = {
		added: 0,
		removed: 0,
		changed: 0,
		breakExistingClients: 0,
		needNewServer: 0,
	};
	for (const verdict of verdicts) {
		if (verdict.status !== "same") counts[verdict.status] += 1;
		if (verdict.breaksExistingClients) counts.breakExistingClients += 1;
		if (verdict.needsNewServer) counts.needNewServer += 1;
	}
	return counts;
}

/** The named shapes a node uses, directly or through other named shapes. */
function shapesUsed(
	node: ShapeNode | undefined,
	shapes: ApiModel["shapes"],
	found: Set<string>,
): Set<string> {
	if (!node) return found;
	if (node.kind === "named") {
		if (found.has(node.name)) return found;
		found.add(node.name);
		return shapesUsed(shapes[node.name], shapes, found);
	}
	if (node.kind === "array") return shapesUsed(node.items, shapes, found);
	if (node.kind === "alternatives") for (const option of node.of) shapesUsed(option, shapes, found);
	if (node.kind === "object")
		for (const field of node.fields) shapesUsed(field.node, shapes, found);
	return found;
}

/**
 * Whether anything differs in one part of an operation: a difference at the part itself, or in
 * a named shape it uses on either side.
 */
function partDiffers(
	differences: readonly Difference[],
	operation: string,
	part: OperationPart,
	sides: ReadonlyArray<{ node: ShapeNode; shapes: ApiModel["shapes"] } | null>,
): boolean {
	const used = new Set<string>();
	for (const side of sides) if (side) shapesUsed(side.node, side.shapes, used);
	return differences.some((difference) =>
		"shape" in difference.at
			? used.has(difference.at.shape)
			: difference.at.operation === operation && difference.at.part === part,
	);
}

type Response = Operation["responses"][number];

/** One response of an opened operation, as a row of its accordion. */
export interface ResponseRow {
	/** As the spec writes it: `200`, `4XX`, `default`. */
	status: string;
	/** The spec's response of this status; null for one only the before spec has. */
	current: Response | null;
	/** The before spec's response of this status; null without one. */
	previous: Response | null;
	/** Added or removed when only one spec has it, changed when its body differs. */
	mark: LineMark;
}

const isSuccess = (status: string) => status.startsWith("2");

/**
 * An operation's responses as the rows of its accordion (TS16): the spec's in its order, then
 * those only the before spec has, with every `2xx` response moved ahead of the rest. Each is
 * marked against the before spec when there is one (TS23).
 */
export function responseRows(
	operation: string,
	current: Operation | null,
	previous: Operation | null,
	compared: { differences: readonly Difference[]; spec: ApiModel; before: ApiModel | null },
): ResponseRow[] {
	// With a before spec, a response of an operation only one spec has is added or removed too.
	const comparing = compared.before !== null;
	const now = current?.responses ?? [];
	const then = previous?.responses ?? [];
	const statuses = [
		...now.map((response) => response.status),
		...then
			.map((response) => response.status)
			.filter((status) => !now.some((response) => response.status === status)),
	];
	const ordered = [
		...statuses.filter((status) => isSuccess(status)),
		...statuses.filter((status) => !isSuccess(status)),
	];
	return ordered.map((status) => {
		const currentResponse = now.find((response) => response.status === status) ?? null;
		const previousResponse = then.find((response) => response.status === status) ?? null;
		const mark = ((): LineMark => {
			if (!comparing) return "same";
			if (!previousResponse) return "added";
			if (!currentResponse) return "removed";
			const bodyDiffers = partDiffers(compared.differences, operation, `response:${status}`, [
				currentResponse.body
					? { node: currentResponse.body.shape.root, shapes: compared.spec.shapes }
					: null,
				previousResponse.body
					? { node: previousResponse.body.shape.root, shapes: compared.before?.shapes ?? {} }
					: null,
			]);
			return bodyDiffers ? "changed" : "same";
		})();
		return { status, current: currentResponse, previous: previousResponse, mark };
	});
}

/** Whether either spec's response of a row has a body, so whether the row opens (TS21). */
export function hasBody(row: ResponseRow): boolean {
	return Boolean(row.current?.body ?? row.previous?.body);
}

/**
 * The status of the open row (TS19, TS20). `chosen` is what the reader last picked for the
 * operation: undefined before any pick, which opens the first row with a body; null when they
 * closed the open row. A pick no row can open any longer counts as no pick.
 */
export function openResponse(
	rows: readonly ResponseRow[],
	chosen: string | null | undefined,
): string | null {
	if (chosen === null) return null;
	const openable = rows.filter((row) => hasBody(row));
	if (chosen !== undefined && openable.some((row) => row.status === chosen)) return chosen;
	return openable[0]?.status ?? null;
}
