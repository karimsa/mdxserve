/**
 * The parts of a store listing file (`listing.md`) that every store's listing reads the same way,
 * shared by `apps/app-store` and `apps/play-store`: one `## ` section per field, `- Label: value`
 * lists and the Screenshots table. Each store's own `listing.ts` says which fields it needs. A
 * missing section, label or table row is an error, so a typo never reaches a store as an empty
 * field.
 */

export interface ScreenshotCopy {
	/** The shot's id. */
	shot: string;
	headline: string;
	subtitle: string;
}

/** Each `## ` heading's body, without the blank lines around it, by heading. */
export function listingSections(source: string): Map<string, string> {
	const found = new Map<string, string>();
	let heading: string | undefined;
	let body: string[] = [];
	const close = () => {
		if (heading === undefined) return;
		if (found.has(heading)) throw new Error(`listing.md has two "## ${heading}" sections`);
		found.set(heading, body.join("\n").replace(/^\n+|\n+$/g, ""));
	};
	for (const line of source.split(/\r?\n/)) {
		if (line.startsWith("## ")) {
			close();
			heading = line.slice(3).trim();
			body = [];
		} else if (heading !== undefined) body.push(line);
	}
	close();
	return found;
}

export function listingSection(found: Map<string, string>, heading: string): string {
	const body = found.get(heading);
	if (body === undefined || body === "")
		throw new Error(`listing.md has no "## ${heading}" section, or it is empty`);
	return body;
}

/** A section of `- Label: value` lines, by label. */
export function listingLabels(found: Map<string, string>, heading: string) {
	const values = new Map<string, string>();
	for (const line of listingSection(found, heading).split("\n")) {
		const match = /^-\s+([^:]+):\s*(.+)$/.exec(line.trim());
		if (match) values.set(match[1].trim(), match[2].trim());
	}
	return (label: string): string => {
		const value = values.get(label);
		if (!value) throw new Error(`listing.md's "## ${heading}" has no "- ${label}: …" line`);
		return value;
	};
}

/** The rows of the Screenshots table, after its header and divider. */
export function screenshotRows(body: string): ScreenshotCopy[] {
	const rows = body
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("|"))
		.map((line) =>
			line
				.replace(/^\||\|$/g, "")
				.split("|")
				.map((cell) => cell.trim()),
		);
	const [header, divider, ...entries] = rows;
	if (!header || !divider || header.join() !== "Shot,Headline,Subtitle")
		throw new Error(
			'listing.md\'s "## Screenshots" table needs the columns Shot, Headline, Subtitle',
		);
	return entries.map((cells) => {
		const [shot, headline, subtitle] = cells;
		if (cells.length !== 3 || !shot || !headline || !subtitle)
			throw new Error(`listing.md's screenshot row "${cells.join(" | ")}" needs three cells`);
		return { shot, headline, subtitle };
	});
}

/** The headline and subtitle of the shot `id`. */
export function screenshotCopy(
	listing: { screenshots: ScreenshotCopy[] },
	id: string,
): ScreenshotCopy {
	const copy = listing.screenshots.find((candidate) => candidate.shot === id);
	if (!copy) throw new Error(`listing.md's "## Screenshots" table has no row for ${id}`);
	return copy;
}
