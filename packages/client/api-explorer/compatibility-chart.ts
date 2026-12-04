import type { ExplorerOperation } from "./operations";
import type { Difference } from "./model";

/** What happens to one operation in one mixed pairing of client and server. */
export type PairingVerdict =
	| { kind: "works" }
	/** The client has no call to it: an old client and an added operation, or the reverse. */
	| { kind: "never-called" }
	| { kind: "breaks"; reasons: Difference[] };

export interface ChartRow {
	row: ExplorerOperation;
	/** A client built for the before spec against a server on the spec. */
	oldClientNewServer: PairingVerdict;
	/** A client built for the spec against a server still on the before spec. */
	newClientOldServer: PairingVerdict;
	/** The operation's differences that break neither pairing. */
	harmless: Difference[];
}

function verdictFor(
	row: ExplorerOperation,
	reaching: readonly Difference[],
	direction: "breaksExistingClients" | "needsNewServer",
): PairingVerdict {
	const status = row.verdict?.status ?? "same";
	if (direction === "breaksExistingClients" ? status === "added" : status === "removed")
		return { kind: "never-called" };
	if (!row.verdict?.[direction]) return { kind: "works" };
	return { kind: "breaks", reasons: reaching.filter((difference) => difference[direction]) };
}

/**
 * The Compatibility chart's rows (S51): each operation's verdict in the two pairings that mix
 * old and new, with the differences that cause a failure. The verdict is the server's
 * (`OperationVerdict`); the differences only say why.
 */
export function chartRows(
	rows: readonly ExplorerOperation[],
	differences: readonly Difference[],
): ChartRow[] {
	return rows.map((row) => {
		const reaching = differences.filter((difference) => difference.reaches.includes(row.key));
		return {
			row,
			oldClientNewServer: verdictFor(row, reaching, "breaksExistingClients"),
			newClientOldServer: verdictFor(row, reaching, "needsNewServer"),
			harmless: reaching.filter(
				(difference) => !difference.breaksExistingClients && !difference.needsNewServer,
			),
		};
	});
}

/** Whether a row works in both mixed pairings: what "Changed only" hides in the chart (S52). */
export function worksBothWays(chart: ChartRow): boolean {
	return chart.oldClientNewServer.kind !== "breaks" && chart.newClientOldServer.kind !== "breaks";
}
