import { z } from "zod";
import { commentThreadSchema } from "@mdxserve/shared/comments-schema";

/**
 * Every change a reader made to the sample server, kept on this phone over its bundled data:
 * whole thread lists per document, ticked boxes by task place, and deleted documents. One
 * AsyncStorage key, so Reset and Remove write once.
 */
const OVERLAY_KEY = "mdxserve:sample:v1";
const OVERLAY_FORMAT = 1;

const tickSchema = z.object({
	ownerId: z.string(),
	ordinal: z.number().int().min(0),
	/** The task item's text when it was ticked, to tell the same item after an app update. */
	label: z.string(),
	checked: z.boolean(),
});

const documentOverlaySchema = z.object({
	/** Goes up with every tick: the second half of the document's version. */
	revision: z.number().int().min(0),
	/** When present, the document's thread list, in place of the bundled one. */
	threads: z.array(commentThreadSchema).optional(),
	ticks: z.array(tickSchema),
});

const overlaySchema = z.object({
	format: z.literal(OVERLAY_FORMAT),
	/** The edition of the generated data these changes were made against. */
	edition: z.string(),
	documents: z.record(z.string(), documentOverlaySchema),
	trashed: z.array(z.string()),
});

export type Tick = z.infer<typeof tickSchema>;
export type DocumentOverlay = z.infer<typeof documentOverlaySchema>;
export type Overlay = z.infer<typeof overlaySchema>;

/** Where the overlay is kept: AsyncStorage on the device, memory in tests. */
export interface OverlayStorage {
	getItem(key: string): Promise<string | null>;
	setItem(key: string, value: string): Promise<void>;
	removeItem(key: string): Promise<void>;
}

function emptyOverlay(edition: string): Overlay {
	return { format: OVERLAY_FORMAT, edition, documents: {}, trashed: [] };
}

/** A change to the overlay: the next overlay (none when nothing changes) and its answer. */
export type OverlayChange<Answer> = (current: Overlay) => { next?: Overlay; answer: Answer };

/**
 * The stored overlay, read once and written one change at a time: each change applies to the
 * newest state and answers only once it is saved (S18). A save that fails puts the overlay back
 * to the last saved one and rejects (S19); changes run in the order they were made (S20).
 * Reset and remove are changes on the same chain, so nothing in flight is saved after them.
 */
export class SampleOverlay {
	private chain: Promise<unknown> = Promise.resolve();
	private saved: Overlay | undefined;

	constructor(
		private readonly storage: OverlayStorage,
		/** The data's edition, and how to carry an overlay of another edition over to it (6.4). */
		private readonly edition: string,
		private readonly reconcile: (overlay: Overlay) => Overlay,
	) {}

	private async load(): Promise<Overlay> {
		if (this.saved) return this.saved;
		const raw = await this.storage.getItem(OVERLAY_KEY);
		let overlay = emptyOverlay(this.edition);
		if (raw !== null) {
			try {
				overlay = overlaySchema.parse(JSON.parse(raw));
			} catch (error) {
				// As the server list does: say so, and start from no changes.
				console.warn(`The sample server's saved changes could not be read: ${String(error)}`);
			}
		}
		if (overlay.edition !== this.edition) {
			overlay = { ...this.reconcile(overlay), edition: this.edition };
			await this.storage.setItem(OVERLAY_KEY, JSON.stringify(overlay));
		}
		this.saved = overlay;
		return overlay;
	}

	private queue<Result>(task: () => Promise<Result>): Promise<Result> {
		const run = this.chain.then(task);
		this.chain = run.catch(() => undefined);
		return run;
	}

	/** The overlay as saved, after every change made before this call. */
	read(): Promise<Overlay> {
		return this.queue(() => this.load());
	}

	change<Answer>(apply: OverlayChange<Answer>): Promise<Answer> {
		return this.queue(async () => {
			const current = await this.load();
			const { next, answer } = apply(current);
			if (next === undefined || next === current) return answer;
			try {
				await this.storage.setItem(OVERLAY_KEY, JSON.stringify(next));
			} catch (error) {
				throw new Error(`The change was not saved on this phone: ${String(error)}`, {
					cause: error,
				});
			}
			this.saved = next;
			return answer;
		});
	}

	/** Undo every change: the empty overlay, saved. */
	reset(): Promise<void> {
		return this.change(() => ({ next: emptyOverlay(this.edition), answer: undefined }));
	}

	/** Delete a stored overlay no instance has read. */
	static forget(storage: OverlayStorage): Promise<void> {
		return storage.removeItem(OVERLAY_KEY);
	}

	/** Forget the overlay: its key is deleted, and the next read starts empty. */
	remove(): Promise<void> {
		return this.queue(async () => {
			await this.storage.removeItem(OVERLAY_KEY);
			this.saved = undefined;
		});
	}
}
