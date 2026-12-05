import type { ApiModel } from "./model";

/**
 * The words Compatibility notes, the Compatibility chart, Release notes and the difference counts
 * say who a difference breaks with (TS35). A code interface has callers where an HTTP API has
 * clients, the implementation where it has a server, and methods where it has operations; the
 * rules behind the words are the same.
 */
export interface Wording {
	/** "breaks existing clients": a note beside a difference. */
	breaks: string;
	/** "break existing clients", after a count. */
	breaksPlural: string;
	/** "needs the new server". */
	needs: string;
	needsPlural: string;
	/** Release notes' group titles. */
	breaksTitle: string;
	needsTitle: string;
	noImpactTitle: string;
	/** What each Release notes group says under its title. */
	breaksSub(before: string, now: string): string;
	needsSub(before: string, now: string): string;
	noImpactSub: string;
	/** "Client" and "Server" in the chart's heads: "Client 1.4", "Server 2.0". */
	client: string;
	server: string;
	/** The chart's pairings that mix old and new. */
	serverFirst: string;
	serverFirstSub: string;
	clientsFirst: string;
	clientsFirstSub: string;
	/** An opened chart row with no failure. */
	noFailure: string;
	/** The chart with "Changed only" on and every row working both ways. */
	allWork: string;
	/** "operation" and "operations". */
	operation: string;
	operations: string;
}

const HTTP: Wording = {
	breaks: "breaks existing clients",
	breaksPlural: "break existing clients",
	needs: "needs the new server",
	needsPlural: "need the new server",
	breaksTitle: "Breaks existing clients",
	needsTitle: "Needs the new server",
	noImpactTitle: "No client impact",
	breaksSub: (before, now) => `A client built for ${before} fails against ${now}.`,
	needsSub: (before, now) => `A client built for ${now} fails against a server still on ${before}.`,
	noImpactSub: "Deprecations, descriptions and other changes no client notices.",
	client: "Client",
	server: "Server",
	serverFirst: "Server ships first",
	serverFirstSub: "an old client meets the new server",
	clientsFirst: "Clients ship first",
	clientsFirstSub: "a new client meets an old server",
	noFailure: "No client fails on it in either pairing.",
	allWork: "Every operation works with an old client and with an old server.",
	operation: "operation",
	operations: "operations",
};

const CODE: Wording = {
	breaks: "breaks existing callers",
	breaksPlural: "break existing callers",
	needs: "needs the new implementation",
	needsPlural: "need the new implementation",
	breaksTitle: "Breaks existing callers",
	needsTitle: "Needs the new implementation",
	noImpactTitle: "No caller impact",
	breaksSub: (before, now) => `A caller written for ${before} fails against ${now}.`,
	needsSub: (before, now) =>
		`A caller written for ${now} fails against an implementation still on ${before}.`,
	noImpactSub: "Deprecations, descriptions and other changes no caller notices.",
	client: "Caller",
	server: "Implementation",
	serverFirst: "Implementation ships first",
	serverFirstSub: "an old caller meets the new implementation",
	clientsFirst: "Callers ship first",
	clientsFirstSub: "a new caller meets an old implementation",
	noFailure: "No caller fails on it in either pairing.",
	allWork: "Every method works with an old caller and with an old implementation.",
	operation: "method",
	operations: "methods",
};

/** The words for a spec of either interface type. */
export function wording(interfaceType: ApiModel["interfaceType"]): Wording {
	return interfaceType === "code" ? CODE : HTTP;
}
