import type { TailscaleDetection } from "./service.js";

/** A detection that finished less than this long ago is not run again by `refresh`. */
const REFRESH_MS = 30_000;
/**
 * The same after a failed detection: the CLI can be slow for a moment (the macOS app's binary
 * often is), and a `tailscale serve` reader is refused until a detection succeeds.
 */
const RETRY_FAILED_MS = 5000;

/**
 * The `Host` values `tailscale serve` publishes this server under, and this machine's MagicDNS
 * name. One per process, owned by `startServer`. Read when the server starts (`detect`), and
 * again on `refresh`, which runs at most once every 30 seconds however often it is called.
 */
export class TailnetHosts {
	private hosts: ReadonlySet<string> = new Set();
	private name: string | undefined;
	private detection: Promise<TailscaleDetection> | undefined;
	private running: Promise<TailscaleDetection> | undefined;
	private finishedAt: number | undefined;
	private lastFailed = false;

	constructor(
		private readonly runDetection: () => Promise<TailscaleDetection>,
		private readonly now: () => number = Date.now,
	) {}

	/**
	 * Lower-cased `Host` values, port included unless it is 443. Empty until `detect` resolves.
	 * The set is replaced, never changed in place, when a detection finds other hosts.
	 */
	current(): ReadonlySet<string> {
		return this.hosts;
	}

	/** This machine's MagicDNS name, lower-cased; undefined until detected or without MagicDNS. */
	dnsName(): string | undefined {
		return this.name;
	}

	private run(): Promise<TailscaleDetection> {
		this.running ??= this.runDetection()
			.catch((error: unknown): TailscaleDetection => ({ kind: "failed", message: String(error) }))
			.then((detection) => {
				if (detection.kind === "running") {
					const hosts = detection.addresses.map((address) => address.host.toLowerCase());
					const changed =
						hosts.length !== this.hosts.size || hosts.some((host) => !this.hosts.has(host));
					if (changed) this.hosts = new Set(hosts);
					this.name = detection.dnsName === "" ? undefined : detection.dnsName.toLowerCase();
				}
				this.finishedAt = this.now();
				this.lastFailed = detection.kind === "failed";
				this.running = undefined;
				return detection;
			});
		return this.running;
	}

	/** Run detection the first time, and resolve with that result on every call. Never rejects. */
	detect(): Promise<TailscaleDetection> {
		this.detection ??= this.run();
		return this.detection;
	}

	/**
	 * Detect again, unless a detection is running (its result is shared) or finished less than
	 * 30 seconds ago (5 seconds when it failed). Never rejects.
	 */
	async refresh(): Promise<void> {
		if (this.running !== undefined) {
			await this.running;
			return;
		}
		if (this.detection === undefined) {
			await this.detect();
			return;
		}
		const wait = this.lastFailed ? RETRY_FAILED_MS : REFRESH_MS;
		if (this.finishedAt !== undefined && this.now() - this.finishedAt < wait) return;
		await this.run();
	}
}
