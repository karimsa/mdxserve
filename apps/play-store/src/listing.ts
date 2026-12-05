/**
 * The Google Play listing (`listing.md`), read into its fields with the parser the App Store
 * listing uses (`@mdxserve/app-store/listing-parser`). The file's top comment says how it is
 * laid out. A missing section, label or table row is an error, so a typo never reaches Google
 * Play as an empty field, and so is a Screenshots row for a shot that does not exist or a shot
 * with no row.
 */
import {
	listingLabels,
	listingSection,
	listingSections,
	screenshotRows,
	type ScreenshotCopy,
} from "@mdxserve/app-store/listing-parser";
import { SHOT_IDS } from "./shots";

export interface Listing {
	name: string;
	shortDescription: string;
	fullDescription: string;
	screenshots: ScreenshotCopy[];
	/** The one line of text shown on the feature graphic. */
	featureGraphic: string;
	urls: { website: string; privacy: string };
	/** The public contact email Google Play shows. */
	email: string;
	category: string;
}

export function parseListing(source: string): Listing {
	const found = listingSections(source);
	const screenshots = screenshotRows(listingSection(found, "Screenshots"));
	const rows = screenshots.map((copy) => copy.shot);
	for (const id of SHOT_IDS)
		if (!rows.includes(id))
			throw new Error(`listing.md's "## Screenshots" table has no row for ${id}`);
	for (const row of rows)
		if (!(SHOT_IDS as readonly string[]).includes(row))
			throw new Error(
				`listing.md's "## Screenshots" table has a row for ${row}, which is not a shot`,
			);
	const url = listingLabels(found, "URLs");
	return {
		name: listingSection(found, "App name"),
		shortDescription: listingSection(found, "Short description"),
		fullDescription: listingSection(found, "Full description"),
		screenshots,
		featureGraphic: listingSection(found, "Feature graphic"),
		urls: { website: url("Website"), privacy: url("Privacy") },
		email: url("Email"),
		category: listingSection(found, "Category"),
	};
}
