import type { ApiModel, Difference, Field } from "./model";

/** A difference in words: what (`subject`, drawn as code), what happened to it, and where. */
export interface DifferenceSentence {
	subject: string | null;
	text: string;
	place: string | null;
}

const PLACE_WORDS: Readonly<Record<string, string>> = {
	path: "path parameter",
	query: "query parameter",
	header: "header",
	cookie: "cookie",
};

/** The parameter a parameters difference names, looked up in either spec, for its place. */
function parameterPlace(
	operation: string,
	name: string | undefined,
	models: ReadonlyArray<ApiModel | null>,
): string {
	for (const model of models) {
		const found = model?.operations.find((candidate) => candidate.key === operation)?.parameters
			?.root;
		const field =
			found?.kind === "object"
				? found.fields.find((candidate: Field) => candidate.name === name)
				: undefined;
		if (field?.place) return PLACE_WORDS[field.place] ?? "parameter";
	}
	return "parameter";
}

/**
 * A trail as one name: `variants[].url`, `resize.maxEdge`.
 * @internal Exported for its tests.
 */
export function trailText(trail: readonly string[]): string {
	return trail.reduce((text, segment) => {
		if (segment === "[]") return `${text}[]`;
		if (segment.startsWith("|")) return `${text}|${Number(segment.slice(1)) + 1}`;
		return text ? `${text}.${segment}` : segment;
	}, "");
}

function verb(difference: Difference): string {
	if (difference.kind !== "changed") return difference.kind;
	return difference.details.join(", ") || "changed";
}

/** One difference as Release notes and the Compatibility chart say it. */
export function describeDifference(
	difference: Difference,
	spec: ApiModel,
	before: ApiModel | null,
): DifferenceSentence {
	const trail = trailText(difference.trail);
	if ("shape" in difference.at) {
		const subject = trail ? `${difference.at.shape}.${trail}` : difference.at.shape;
		return { subject, text: verb(difference), place: trail ? "field" : "shape" };
	}
	const { part } = difference.at;
	if (part === "operation") {
		if (difference.kind !== "changed")
			return {
				subject: null,
				text: `${spec.interfaceType === "code" ? "Method" : "Operation"} ${difference.kind}`,
				place: null,
			};
		return { subject: null, text: capitalize(verb(difference)), place: null };
	}
	if (spec.interfaceType === "code" && part !== "request") {
		return codeSentence(difference, trail, [spec, before]);
	}
	if (part === "parameters") {
		if (!trail) return { subject: "parameters", text: verb(difference), place: null };
		return {
			subject: trail,
			text: verb(difference),
			place: parameterPlace(difference.at.operation, difference.trail[0], [spec, before]),
		};
	}
	if (part === "request") {
		if (!trail) return { subject: null, text: `Request body ${verb(difference)}`, place: null };
		return { subject: trail, text: verb(difference), place: "request body" };
	}
	const status = part.slice("response:".length);
	if (!trail) return { subject: null, text: `${status} response ${verb(difference)}`, place: null };
	return { subject: trail, text: verb(difference), place: `${status} response` };
}

/**
 * A difference in a method's input or a response, as a code interface says it (TS35): a
 * parameter, the result, or an error named by its type.
 */
function codeSentence(
	difference: Difference,
	trail: string,
	models: ReadonlyArray<ApiModel | null>,
): DifferenceSentence {
	if (!("operation" in difference.at)) throw new Error("not an operation's part");
	const { operation, part } = difference.at;
	if (part === "parameters") {
		if (!trail) return { subject: null, text: `Input ${verb(difference)}`, place: null };
		return {
			subject: trail,
			text: verb(difference),
			place: difference.trail.length === 1 ? "parameter" : "input",
		};
	}
	const status = part.slice("response:".length);
	const label = models
		.flatMap((model) => model?.operations.find((candidate) => candidate.key === operation) ?? [])
		.flatMap((candidate) => candidate.responses)
		.find((response) => response.status === status)?.label;
	const where = status.startsWith("2") ? "result" : `error ${label ?? status}`;
	if (!trail)
		return { subject: null, text: `${capitalize(where)} ${verb(difference)}`, place: null };
	return { subject: trail, text: verb(difference), place: where };
}

function capitalize(text: string): string {
	return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

export type ReleaseNotesGroupKind = "breaks" | "needs" | "none";

export interface ReleaseNotesGroup {
	kind: ReleaseNotesGroupKind;
	differences: Difference[];
}

/**
 * The differences in three groups (S50): those that break existing clients, those that need the
 * new server, and those with no client impact. A difference that does both is in the first
 * two. Only differences that reach one of `operations` are kept; empty groups are left out.
 */
export function releaseNotes(
	differences: readonly Difference[],
	operations: ReadonlySet<string>,
): ReleaseNotesGroup[] {
	const shown = differences.filter((difference) =>
		difference.reaches.some((operation) => operations.has(operation)),
	);
	const groups: ReleaseNotesGroup[] = [
		{ kind: "breaks", differences: shown.filter((difference) => difference.breaksExistingClients) },
		{ kind: "needs", differences: shown.filter((difference) => difference.needsNewServer) },
		{
			kind: "none",
			differences: shown.filter(
				(difference) => !difference.breaksExistingClients && !difference.needsNewServer,
			),
		},
	];
	return groups.filter((group) => group.differences.length > 0);
}
