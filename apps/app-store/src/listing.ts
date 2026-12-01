/**
 * The App Store listing (`listing.md`), read into its fields. The file's top comment says how it
 * is laid out: one `## ` section per field, a table for the screenshots, and `- Label: value`
 * lists for the URLs, categories and review contact. A missing section, label or table row is
 * an error, so a typo never reaches App Store Connect as an empty field. Only "Promotional text"
 * may be left out: App Store Connect shows it above the description, and it is for news.
 */

export interface ScreenshotCopy {
	/** The shot's id (`src/shots.ts`). */
	shot: string;
	headline: string;
	subtitle: string;
}

export interface Listing {
	name: string;
	subtitle: string;
	/** Absent when `listing.md` has no "## Promotional text" section. */
	promotionalText: string | undefined;
	keywords: string;
	description: string;
	screenshots: ScreenshotCopy[];
	urls: { marketing: string; support: string; privacy: string };
	categories: { primary: string; secondary: string };
	copyright: string;
	reviewNotes: string;
	reviewContact: { firstName: string; lastName: string; email: string };
}

/** Each `## ` heading's body, without the blank lines around it, by heading. */
function sections(source: string): Map<string, string> {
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

function section(found: Map<string, string>, heading: string): string {
	const body = found.get(heading);
	if (body === undefined || body === "")
		throw new Error(`listing.md has no "## ${heading}" section, or it is empty`);
	return body;
}

/** A section of `- Label: value` lines, by label. */
function labelled(found: Map<string, string>, heading: string) {
	const values = new Map<string, string>();
	for (const line of section(found, heading).split("\n")) {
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
function screenshotRows(body: string): ScreenshotCopy[] {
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

export function parseListing(source: string): Listing {
	const found = sections(source);
	const url = labelled(found, "URLs");
	const category = labelled(found, "Categories");
	const contact = labelled(found, "Review contact");
	return {
		name: section(found, "App name"),
		subtitle: section(found, "Subtitle"),
		promotionalText: found.has("Promotional text") ? section(found, "Promotional text") : undefined,
		keywords: section(found, "Keywords"),
		description: section(found, "Description"),
		screenshots: screenshotRows(section(found, "Screenshots")),
		urls: { marketing: url("Marketing"), support: url("Support"), privacy: url("Privacy") },
		categories: { primary: category("Primary"), secondary: category("Secondary") },
		copyright: section(found, "Copyright"),
		reviewNotes: section(found, "App Review notes"),
		reviewContact: {
			firstName: contact("First name"),
			lastName: contact("Last name"),
			email: contact("Email"),
		},
	};
}

/** The headline and subtitle of the shot `id`. */
export function screenshotCopy(listing: Listing, id: string): ScreenshotCopy {
	const copy = listing.screenshots.find((candidate) => candidate.shot === id);
	if (!copy) throw new Error(`listing.md's "## Screenshots" table has no row for ${id}`);
	return copy;
}

/**
 * fastlane deliver's metadata folder for `listing`, as relative path → contents (each file ends
 * in a newline). `phone` is the review contact's number, which the repository never holds.
 * Without promotional text there is no `promotional_text.txt`, and deliver leaves that field as
 * it is on App Store Connect.
 */
export function deliverMetadata(listing: Listing, phone: string): Map<string, string> {
	const files: [string, string][] = [
		["copyright.txt", listing.copyright],
		["primary_category.txt", listing.categories.primary],
		["secondary_category.txt", listing.categories.secondary],
		["en-US/name.txt", listing.name],
		["en-US/subtitle.txt", listing.subtitle],
		["en-US/keywords.txt", listing.keywords],
		["en-US/description.txt", listing.description],
		["en-US/marketing_url.txt", listing.urls.marketing],
		["en-US/support_url.txt", listing.urls.support],
		["en-US/privacy_url.txt", listing.urls.privacy],
		["review_information/first_name.txt", listing.reviewContact.firstName],
		["review_information/last_name.txt", listing.reviewContact.lastName],
		["review_information/email_address.txt", listing.reviewContact.email],
		["review_information/phone_number.txt", phone],
		["review_information/notes.txt", listing.reviewNotes],
	];
	if (listing.promotionalText !== undefined)
		files.push(["en-US/promotional_text.txt", listing.promotionalText]);
	return new Map(files.map(([file, value]) => [file, `${value}\n`]));
}
