import { Text, View } from "react-native";
import { Icon } from "./Icon";

/**
 * The soft badge tints a branch is drawn in (`Badge`'s soft tones): the chart hues as tinted
 * pairs that read at 4.5:1 or more in both themes, and a bordered neutral for a detached HEAD.
 */
const TONES = {
	teal: { box: "bg-surface-accent-soft border-transparent", label: "text-text-accent" },
	blue: { box: "bg-status-info-bg border-transparent", label: "text-status-info-fg" },
	amber: { box: "bg-status-warn-bg border-transparent", label: "text-status-warn-fg" },
	violet: { box: "bg-status-note-bg border-transparent", label: "text-status-note-fg" },
	green: { box: "bg-status-ok-bg border-transparent", label: "text-status-ok-fg" },
	neutral: { box: "bg-surface-sunken border-border-default", label: "text-text-muted" },
} as const;

/**
 * A git branch as a small rounded pill: its glyph and name, one line, the name giving way in its
 * middle where the platform can (the app; the web cuts it at the end).
 */
export function BranchBadge({
	tone,
	icon,
	text,
	testID,
}: {
	tone: keyof typeof TONES;
	icon: string;
	text: string;
	/** On the name. */
	testID?: string;
}) {
	const look = TONES[tone];
	return (
		<View
			className={`min-w-0 shrink flex-row items-center gap-1 self-center rounded-full border px-1.5 ${look.box}`}
		>
			<Icon name={icon} size={11} className={`shrink-0 ${look.label}`} />
			<Text
				numberOfLines={1}
				ellipsizeMode="middle"
				testID={testID}
				className={`shrink font-sans font-semibold leading-normal text-[length:var(--size-xs)] ${look.label}`}
			>
				{text}
			</Text>
		</View>
	);
}
