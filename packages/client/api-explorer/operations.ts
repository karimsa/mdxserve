import type {
	ApiModel,
	Difference,
	Operation,
	OperationPart,
	OperationVerdict,
	ShapeNode,
} from "./model";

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
	/** Matched, case ignored, against method, path and summary; every word must match. */
	text: string;
	/** Joined with "or"; none chosen means every tag. */
	tags: readonly string[];
	/** Only operations that differ. */
	changedOnly: boolean;
}

function matchesText(row: ExplorerOperation, text: string): boolean {
	const words = text.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return true;
	const haystack = [row.operation.method, row.operation.path, row.operation.summary ?? ""]
		.join(" ")
		.toLowerCase();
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
	declared: boolean;
}

function allTags(spec: ApiModel, before: ApiModel | null): TagInfo[] {
	const tags: TagInfo[] = [];
	const seen = new Set<string>();
	const add = (name: string, description: Operation["description"], declared: boolean) => {
		if (seen.has(name)) return;
		seen.add(name);
		tags.push({ name, description, declared });
	};
	for (const tag of [...spec.tags, ...(before?.tags ?? [])]) add(tag.name, tag.description, true);
	const operations = [...spec.operations, ...(before?.operations ?? [])];
	for (const operation of operations) for (const tag of operation.tags) add(tag, null, false);
	if (operations.some((operation) => operation.tags.length === 0)) add(UNTAGGED, null, false);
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
export function partDiffers(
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
