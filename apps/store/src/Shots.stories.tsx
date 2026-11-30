import type { Meta, StoryObj } from "@storybook/react-vite";
import { captureUrl } from "./captures";
import { shotById, type ShotId } from "./shots";
import { StoreFrame } from "./StoreFrame";

interface ShotStoryProps {
	shot: ShotId;
	headline: string;
	subtitle: string;
}

function ShotStory({ shot, headline, subtitle }: ShotStoryProps) {
	return (
		<StoreFrame
			shot={shotById(shot)}
			headline={headline}
			subtitle={subtitle}
			capture={captureUrl(shot)}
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

export const Reader: Story = {
	args: {
		shot: "reader",
		headline: "See what your agent plans to build",
		subtitle: "Design docs, plans and notes from your computer, laid out beautifully.",
	},
};

export const Comments: Story = {
	args: {
		shot: "comments",
		headline: "Review a doc like it's a PR",
		subtitle: "Comment on a line, your agent revises, and you resolve the thread.",
	},
};

export const Diagram: Story = {
	args: {
		shot: "diagram",
		headline: "Know the design before you approve",
		subtitle: "Zoom through your agent's diagram until every step makes sense.",
	},
};

export const Data: Story = {
	args: {
		shot: "data",
		headline: "Read the data your way",
		subtitle: "Sort, filter and switch units in your view while the doc stays as is.",
	},
};

export const DuoInner: Story = {
	args: {
		shot: "duo-inner",
		headline: "Unfold for the whole picture",
		subtitle: "On iPhone Duo, diagrams spread across the open screen.",
	},
};

export const DuoOuter: Story = {
	args: {
		shot: "duo-outer",
		headline: "Folded, the controls move aside",
		subtitle: "They sit in iPhone Duo's side bar, so the diagram keeps the screen.",
	},
};
