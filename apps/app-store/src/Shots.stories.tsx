import type { Meta, StoryObj } from "@storybook/react-vite";
import listingSource from "../listing.md?raw";
import { bezelUrl } from "./bezels";
import { captureUrl } from "./captures";
import { parseListing } from "./listing";
import { screenshotCopy } from "./listing-parser";
import { shotById, type ShotId } from "./shots";
import { StoreFrame } from "./StoreFrame";

interface ShotStoryProps {
	shot: ShotId;
	headline: string;
	subtitle: string;
}

function ShotStory({ shot, headline, subtitle }: ShotStoryProps) {
	const { bezel } = shotById(shot).device;
	return (
		<StoreFrame
			shot={shotById(shot)}
			headline={headline}
			subtitle={subtitle}
			capture={captureUrl(shot)}
			bezel={bezel && bezelUrl(bezel.file)}
		/>
	);
}

/** The App Store set, in its order. Each story is one image at its exact size. */
const meta = {
	title: "Store/Shots",
	component: ShotStory,
	parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ShotStory>;

export default meta;

type Story = StoryObj<typeof meta>;

const listing = parseListing(listingSource);

/**
 * The story of `shot`, with its headline and subtitle from listing.md: its own row, or its iPhone
 * counterpart's for a Duo or iPad version.
 */
function story(shot: ShotId): Story {
	const { headline, subtitle } = screenshotCopy(listing, shotById(shot).copy);
	return { args: { shot, headline, subtitle } };
}

export const Reader = story("reader");
export const Comments = story("comments");
export const Diagram = story("diagram");
export const Data = story("data");
export const DuoReader = story("duo-reader");
export const DuoComments = story("duo-comments");
export const DuoOuter = story("duo-outer");
export const DuoData = story("duo-data");
export const DuoInner = story("duo-inner");
export const IpadReader = story("ipad-reader");
export const IpadComments = story("ipad-comments");
export const IpadDiagram = story("ipad-diagram");
export const IpadData = story("ipad-data");
