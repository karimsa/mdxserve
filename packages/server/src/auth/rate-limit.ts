import { MAX_TRACKED_ADDRESSES } from "./policy.js";

/**
 * At most `limit` accepted takes per key within a sliding window of `windowSeconds`. Per-process
 * state, an instance field of its owner: the times of each key's accepted takes, a key whose
 * window is empty dropped, and at most `MAX_TRACKED_ADDRESSES` keys, the least recent dropped.
 */
export class RateLimit {
	private readonly takes = new Map<string, number[]>();

	constructor(
		private readonly limit: number,
		private readonly windowSeconds: number,
	) {}

	/** Count a take of `key` at `now` (seconds since the epoch); false, and not counted, when over the limit. */
	take(key: string, now: number): boolean {
		this.forget(now);
		const recent = this.takes.get(key) ?? [];
		if (recent.length >= this.limit) return false;
		// Re-inserted so the map's first key is always the least recently used.
		this.takes.delete(key);
		this.takes.set(key, [...recent, now]);
		if (this.takes.size > MAX_TRACKED_ADDRESSES) {
			const oldest = this.takes.keys().next().value;
			if (oldest !== undefined) this.takes.delete(oldest);
		}
		return true;
	}

	/** @internal Exported for its tests: how many keys are remembered. */
	size(): number {
		return this.takes.size;
	}

	private forget(now: number): void {
		for (const [key, times] of this.takes) {
			const recent = times.filter((time) => time > now - this.windowSeconds);
			if (recent.length === 0) this.takes.delete(key);
			else if (recent.length !== times.length) this.takes.set(key, recent);
		}
	}
}
