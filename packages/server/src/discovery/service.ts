import { buildAdvert, type Advert, type AdvertInput } from "./advert.js";

/**
 * Puts an advert on the local network and takes it off. `publish` resolves with the instance
 * name it ended up under (another responder may already own the name, so it can be `box (2)`);
 * any method may reject, and the service turns that into a `failed` result.
 */
export interface AdvertPublisher {
	publish(advert: Advert): Promise<{ instanceName: string }>;
	/** Change what an advert already out says: its TXT record, port or addresses. */
	update(advert: Advert): Promise<void>;
	/** Withdraw the advert (goodbye packets) and let go of the socket. */
	stop(): Promise<void>;
}

export type SyncResult =
	| { kind: "published"; instanceName: string; advert: Advert }
	| { kind: "updated"; advert: Advert }
	| { kind: "unchanged" }
	| { kind: "withdrawn" }
	/** Nothing is out and nothing should be: see `AdvertPlan`, or the service was stopped. */
	| { kind: "none"; reason: "loopback-only" | "no-interface" | "stopped" }
	| { kind: "failed"; message: string };

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function sameAdvert(left: Advert | undefined, right: Advert | undefined): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Owns whether this server's advert is out on the local network. One per process, created by
 * `startServer` unless `--no-advertise`. `sync` makes what is out equal `buildAdvert(input)`:
 * it publishes, updates or withdraws. Calls run one at a time, and no method ever throws.
 */
export class DiscoveryService {
	/** The advert that is out, if any. */
	private out: Advert | undefined;
	/** The last advert a sync tried and failed to put out, so a broken network is not retried every poll. */
	private failed: Advert | undefined;
	private stopped = false;
	private queue: Promise<unknown> = Promise.resolve();

	constructor(private readonly publisher: AdvertPublisher) {}

	private serial<Result>(task: () => Promise<Result>): Promise<Result> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	sync(input: AdvertInput): Promise<SyncResult> {
		return this.serial(() => this.syncNow(input));
	}

	private async syncNow(input: AdvertInput): Promise<SyncResult> {
		if (this.stopped) return { kind: "none", reason: "stopped" };
		const plan = buildAdvert(input);
		if (plan.kind === "none") {
			this.failed = undefined;
			if (this.out === undefined) return plan;
			return this.withdraw();
		}
		const { advert } = plan;
		if (sameAdvert(this.out, advert) || sameAdvert(this.failed, advert)) {
			return { kind: "unchanged" };
		}
		try {
			if (this.out === undefined) {
				const { instanceName } = await this.publisher.publish(advert);
				this.out = advert;
				this.failed = undefined;
				return { kind: "published", instanceName, advert };
			}
			await this.publisher.update(advert);
			this.out = advert;
			this.failed = undefined;
			return { kind: "updated", advert };
		} catch (error) {
			this.failed = advert;
			return { kind: "failed", message: messageOf(error) };
		}
	}

	private async withdraw(): Promise<SyncResult> {
		this.out = undefined;
		try {
			await this.publisher.stop();
			return { kind: "withdrawn" };
		} catch (error) {
			return { kind: "failed", message: messageOf(error) };
		}
	}

	/** Withdraw the advert for good; later syncs do nothing. */
	stop(): Promise<SyncResult> {
		return this.serial(async () => {
			this.stopped = true;
			if (this.out === undefined) return { kind: "none", reason: "stopped" };
			return this.withdraw();
		});
	}
}
