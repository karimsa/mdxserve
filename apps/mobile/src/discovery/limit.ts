import type { ProbeResult } from "../servers/connection";

/** A probe that can be called off while it waits for its turn. */
export type CancellableProbe = (origin: string, signal?: AbortSignal) => Promise<ProbeResult>;

/**
 * `probe`, run at most `limit` times at once; the rest wait their turn in order. Found servers
 * can be many (a tailnet of 64 machines), and the phone should not open them all at once. A
 * finished call hands its slot straight to the next waiting one. A call whose `signal` was
 * aborted while it waited never starts: the screen it was for has gone.
 */
export function limitConcurrency(
	probe: (origin: string) => Promise<ProbeResult>,
	limit: number,
): CancellableProbe {
	let running = 0;
	const waiting: Array<() => void> = [];
	const release = () => {
		const next = waiting.shift();
		if (next === undefined) running -= 1;
		else next();
	};
	return async (origin, signal) => {
		if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
		else running += 1;
		try {
			if (signal?.aborted === true) return { kind: "failed", cause: "cancelled" };
			return await probe(origin);
		} finally {
			release();
		}
	};
}
