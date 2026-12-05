/**
 * The App Store listing (`listing.md`), read into its fields. The file's top comment says how it
 * is laid out: one `## ` section per field, a table for the screenshots, and `- Label: value`
 * lists for the URLs, categories and review contact. A missing section, label or table row is
 * an error, so a typo never reaches App Store Connect as an empty field. Only "Promotional text"
 * may be left out: App Store Connect shows it above the description, and it is for news.
 */
import {
	listingLabels,
	listingSection,
	listingSections,
	screenshotRows,
	type ScreenshotCopy,
} from "./listing-parser";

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

export function parseListing(source: string): Listing {
	const found = listingSections(source);
	const url = listingLabels(found, "URLs");
	const category = listingLabels(found, "Categories");
	const contact = listingLabels(found, "Review contact");
	return {
		name: listingSection(found, "App name"),
		subtitle: listingSection(found, "Subtitle"),
		promotionalText: found.has("Promotional text")
			? listingSection(found, "Promotional text")
			: undefined,
		keywords: listingSection(found, "Keywords"),
		description: listingSection(found, "Description"),
		screenshots: screenshotRows(listingSection(found, "Screenshots")),
		urls: { marketing: url("Marketing"), support: url("Support"), privacy: url("Privacy") },
		categories: { primary: category("Primary"), secondary: category("Secondary") },
		copyright: listingSection(found, "Copyright"),
		reviewNotes: listingSection(found, "App Review notes"),
		reviewContact: {
			firstName: contact("First name"),
			lastName: contact("Last name"),
			email: contact("Email"),
		},
	};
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
