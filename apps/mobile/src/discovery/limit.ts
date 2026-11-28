import type { Probe } from "../servers/connection";

/**
 * `probe`, run at most `limit` times at once; the rest wait their turn in order. Found servers
 * can be many (a tailnet of 64 machines), and the phone should not open them all at once. A
 * finished call hands its slot straight to the next waiting one.
 */
export function limitConcurrency(probe: Probe, limit: number): Probe {
	let running = 0;
	const waiting: Array<() => void> = [];
	return async (origin) => {
		if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
		else running += 1;
		try {
			return await probe(origin);
		} finally {
			const next = waiting.shift();
			if (next === undefined) running -= 1;
			else next();
		}
	};
}
