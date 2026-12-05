/**
 * The code interface convention (TS6, TS14): which operation is a method of which service, and
 * what an operation or a tag does that the convention does not allow. The format parser gathers
 * the facts (`ConventionFacts`); the rules are here. Pure.
 */

/** One operation as the convention looks at it. */
export interface ConventionOperation {
	/** How the warning names it: its `operationId`, or its method and path. */
	label: string;
	operationId: string | null;
	/** Upper case: `POST`. */
	method: string;
	tags: readonly string[];
	/** Whether the operation or its path declares `parameters`. */
	declaresParameters: boolean;
	/** Its responses' statuses as written: `200`, `default`, `404`. */
	statuses: readonly string[];
}

interface ConventionTag {
	name: string;
	/** The kind annotations on the tag, in the order written. */
	kinds: readonly string[];
}

export interface ConventionFacts {
	operations: readonly ConventionOperation[];
	tags: readonly ConventionTag[];
}

export interface ConventionReport {
	/** Each operation that does not follow the convention, with every reason, in the spec's order. */
	operations: { label: string; reasons: string[] }[];
	/** Each tag with more than one kind annotation (TS12). */
	tags: { name: string; kinds: string[] }[];
}

/**
 * The service and method an `operationId` names (TS6): `<Service>.<method>`, split at its last
 * dot, with `<Service>` among the operation's tags. Null when it does not.
 */
export function methodOf(
	operationId: string,
	tags: readonly string[],
): { service: string; method: string } | null {
	const dot = operationId.lastIndexOf(".");
	if (dot <= 0 || dot === operationId.length - 1) return null;
	const service = operationId.slice(0, dot);
	return tags.includes(service) ? { service, method: operationId.slice(dot + 1) } : null;
}

const isSuccess = (status: string) => /^2/.test(status);

function reasonsFor(operation: ConventionOperation): string[] {
	const reasons: string[] = [];
	if (operation.operationId === null) reasons.push("it has no operationId");
	else if (methodOf(operation.operationId, operation.tags) === null)
		reasons.push("its operationId is not <Service>.<method> with <Service> among its tags");
	if (operation.method !== "POST") reasons.push(`it is a ${operation.method}, not a POST`);
	if (operation.declaresParameters) reasons.push("it declares parameters");
	const successes = operation.statuses.filter(isSuccess);
	if (successes.length === 0) reasons.push("it has no 2xx response");
	else if (successes.length > 1)
		reasons.push(`it has more than one 2xx response (${successes.join(", ")})`);
	const others = operation.statuses.filter((status) => !isSuccess(status) && status !== "default");
	if (others.length > 0)
		reasons.push(
			`it has ${others.length === 1 ? "a response" : "responses"} other than a 2xx and default (${others.join(", ")})`,
		);
	return reasons;
}

/** What in a code interface's spec does not follow the convention (TS14). Empty lists when all of it does. */
export function checkConvention(facts: ConventionFacts): ConventionReport {
	return {
		operations: facts.operations
			.map((operation) => ({ label: operation.label, reasons: reasonsFor(operation) }))
			.filter((offender) => offender.reasons.length > 0),
		tags: facts.tags
			.filter((tag) => tag.kinds.length > 1)
			.map((tag) => ({ name: tag.name, kinds: [...tag.kinds] })),
	};
}

/** The report in one sentence per offender, for the diagnostic; null when nothing offends. */
export function conventionMessage(report: ConventionReport): string | null {
	const sentences = [
		...report.operations.map((offender) => `${offender.label}: ${offender.reasons.join("; ")}.`),
		...report.tags.map(
			(tag) =>
				`Tag ${tag.name} has more than one kind annotation (${tag.kinds.map((kind) => `@${kind}`).join(", ")}): the first is used.`,
		),
	];
	return sentences.length > 0 ? sentences.join(" ") : null;
}
