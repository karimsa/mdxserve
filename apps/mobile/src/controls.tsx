import { ActivityIndicator, TextInput, type TextInputProps } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { usePlaceholderColour } from "./placeholder";

/**
 * The app's one shape for buttons and fields, so no screen draws its own:
 *
 * - A button is a pill (`rounded-full`). A screen's own action (Add, Pair, Save key, Remove)
 *   is `large`, 50 points tall and as wide as its column; one beside a row's text is `compact`,
 *   44 points tall and as wide as its words.
 * - `primary` is the accent with white words, `destructive` the danger colour with white words,
 *   `secondary` an outline. A primary or destructive button that cannot be pressed yet is
 *   greyed. Actions said in words alone (Cancel, Try again, Show) stay text, with a 44 point
 *   target.
 * - A field is a capsule like the buttons beside it: at least 48 points tall with corners of
 *   half that (24 points), so one line of text is fully rounded and a read-only field that
 *   wraps keeps the same corners. One border colour and one padding, whether it is typed in,
 *   read only, or in a monospace font.
 */
type ButtonTone = "primary" | "destructive" | "secondary";

/** The box of each size: its height and side padding. */
const SIZE_BOX = {
	large: "min-h-[50px] px-5",
	compact: "min-h-[44px] px-[18px]",
};
const SIZE_WORDS = { large: "md", compact: "sm" } as const;

/** The box and the words of each tone, and of a primary or destructive one not yet usable. */
const TONE_BOX = {
	primary: "bg-surface-accent",
	destructive: "bg-status-danger-solid",
	secondary: "border border-border-strong",
	disabled: "bg-surface-hover",
};
const TONE_WORDS = {
	primary: "text-white",
	destructive: "text-white",
	secondary: "text-text-heading",
	disabled: "text-text-subtle",
};

export function PillButton({
	label,
	onPress,
	tone = "primary",
	size = "large",
	busy = false,
	disabled = false,
	accessibilityLabel,
	accessibilityHint,
}: {
	label: string;
	onPress: () => void;
	tone?: ButtonTone;
	size?: keyof typeof SIZE_BOX;
	/** Working: a spinner before the words, and it cannot be pressed again. */
	busy?: boolean;
	disabled?: boolean;
	accessibilityLabel?: string;
	accessibilityHint?: string;
}) {
	const look = tone !== "secondary" && disabled && !busy ? "disabled" : tone;
	return (
		<Pressable
			onPress={onPress}
			disabled={disabled || busy}
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			accessibilityHint={accessibilityHint}
			accessibilityState={{ disabled: disabled || busy, busy }}
			className={`flex-row items-center justify-center gap-2 rounded-full ${SIZE_BOX[size]} ${TONE_BOX[look]}`}
		>
			{busy ? (
				<ActivityIndicator size="small" color={tone === "secondary" ? undefined : "white"} />
			) : null}
			<Text size={SIZE_WORDS[size]} weight="bold" numberOfLines={1} className={TONE_WORDS[look]}>
				{label}
			</Text>
		</Pressable>
	);
}

/**
 * A text field. `mono` for a key or code; `onCard` when it sits on a card, so it takes the
 * page's colour to stand out from the card.
 */
export function TextField({
	mono = false,
	onCard = false,
	...props
}: Omit<TextInputProps, "className" | "style"> & {
	mono?: boolean;
	onCard?: boolean;
	style?: TextInputProps["style"];
}) {
	const placeholderColour = usePlaceholderColour();
	return (
		<TextInput
			placeholderTextColor={placeholderColour}
			{...props}
			className={`min-h-[48px] rounded-[24px] border border-border-default px-4 py-3 text-text-body ${mono ? "font-mono" : "font-sans"} ${onCard ? "bg-surface-page" : "bg-surface-card"}`}
		/>
	);
}
