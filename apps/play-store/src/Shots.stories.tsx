import type { Meta, StoryObj } from "@storybook/react-vite";
import { Frame } from "@mdxserve/app-store/frame";
import { screenshotCopy } from "@mdxserve/app-store/listing-parser";
import iconArtwork from "../../mobile/assets/icon.png";
import lockupArtwork from "../../mobile/assets/opening-dark.png";
import listingSource from "../listing.md?raw";
import { AssetFrame } from "./AssetFrame";
import { captureUrl } from "./captures";
import { parseListing } from "./listing";
import { shotById, type ShotId } from "./shots";

interface ShotStoryProps {
	shot: ShotId;
	headline: string;
	subtitle: string;
}

function ShotStory({ shot, headline, subtitle }: ShotStoryProps) {
	return (
		<Frame
			shot={shotById(shot)}
			headline={headline}
			subtitle={subtitle}
			capture={captureUrl(shot)}
			captureHint="Run yarn play-store capture, or drop the screenshot into apps/play-store/captures/."
		/>
	);
}

/** The Google Play set. Each story is one image at its exact size. */
const meta = {
	title: "Store/Shots",
	component: ShotStory,
	parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ShotStory>;

export default meta;

type Story = StoryObj<typeof meta>;

const listing = parseListing(listingSource);

/** The story of `shot`, with its headline and subtitle from listing.md. */
function story(shot: ShotId): Story {
	const { headline, subtitle } = screenshotCopy(listing, shot);
	return { args: { shot, headline, subtitle } };
}

export const Reader = story("reader");
export const Comments = story("comments");
export const Diagram = story("diagram");
export const Data = story("data");

/**
 * The feature graphic, 1024×500: the app's lockup (the launch image's artwork, `yarn mobile icon`)
 * and one line from listing.md. Google crops the edges and overlays a play button on part of the
 * image, so everything sits inside the central 80% (x 102 to 922, y 50 to 450) and the type is large.
 */
export const FeatureGraphic: StoryObj = {
	render: () => (
		<AssetFrame id="feature-graphic">
			<img
				src={lockupArtwork}
				alt=""
				style={{ position: "absolute", left: 90, top: 70, width: 360, height: 360 }}
			/>
			<div
				style={{
					position: "absolute",
					left: 480,
					top: 70,
					width: 430,
					height: 360,
					display: "flex",
					alignItems: "center",
				}}
			>
				<h1
					style={{
						margin: 0,
						fontSize: 58,
						fontWeight: 800,
						letterSpacing: -1.5,
						lineHeight: 1.08,
						color: "var(--text-heading)",
						textWrap: "balance",
					}}
				>
					{listing.featureGraphic}
				</h1>
			</div>
		</AssetFrame>
	),
};

/**
 * The icon, 512×512: the app icon's artwork (assets/icon.png), a full square with no rounded
 * corners and no transparency: Google applies its own mask and shadow.
 */
export const Icon: StoryObj = {
	render: () => (
		<AssetFrame id="icon">
			<img src={iconArtwork} alt="" style={{ display: "block", width: 512, height: 512 }} />
		</AssetFrame>
	),
};
