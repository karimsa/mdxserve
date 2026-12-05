import { useRef, useState, type ComponentRef } from "react";
import { Platform, Text, View } from "react-native";
import type { DifferenceCounts as Counts } from "@mdxserve/client/api-explorer/operations";
import { Icon } from "../../primitives/Icon";
import { Pressable } from "../../primitives/Pressable";
import { useWording } from "./context";
import { useDismiss } from "./dismiss";
import { Popover } from "./Popover";
import { DIRECTIONS } from "./parts";

/**
 * The difference counts at the top right of the card (S36): an icon and up to three numbers.
 * Hovering them with a mouse, or pressing them (a tap, a click, Enter or Space), opens a card
 * under them that names the numbers (S37). Pressing them again, pressing anywhere else or Escape
 * closes it. A press that closes the card under a resting mouse keeps it closed until the mouse
 * leaves, or the card would stay open on the hover alone.
 */
export function DifferenceCounts({
	counts,
	beforeLabel,
}: {
	counts: Counts;
	beforeLabel: string | null;
}) {
	const [hovered, setHovered] = useState(false);
	const [pinned, setPinned] = useState(false);
	const [closedUnderMouse, setClosedUnderMouse] = useState(false);
	const container = useRef<ComponentRef<typeof View>>(null);
	const open = pinned || (hovered && !closedUnderMouse);
	const layer = useRef<unknown>(null);
	const close = () => {
		setPinned(false);
		setClosedUnderMouse(hovered);
	};
	useDismiss(open, [container, layer], close);
	const words = useWording();
	const plural = (count: number) => (count === 1 ? words.operation : words.operations);

	const numbers = [
		{ count: counts.added, sign: "+", tone: "text-status-ok-fg", word: "added" },
		{ count: counts.removed, sign: "−", tone: "text-status-danger-fg", word: "removed" },
		{ count: counts.changed, sign: "~", tone: "text-status-warn-fg", word: "changed" },
	];
	const summary = numbers
		.map((number) => `${number.count} ${plural(number.count)} ${number.word}`)
		.join(", ");

	return (
		<View
			ref={container}
			className="relative ml-auto self-center"
			onPointerEnter={(event) => {
				// A touch has no hover: its pointerenter would open a card that no pointerleave closes.
				// In the app a press opens it, with a pointer too: its card is a modal layer, which
				// takes the pointer away from the counts, so no pointerleave would close it.
				if (Platform.OS === "web" && event.nativeEvent.pointerType === "mouse") setHovered(true);
			}}
			onPointerLeave={() => {
				setHovered(false);
				setClosedUnderMouse(false);
			}}
		>
			<Pressable
				aria-label={`Differences from the before spec: ${summary}`}
				aria-expanded={open}
				onPress={() => (open ? close() : setPinned(true))}
				className={`-mx-1.5 -my-1 flex-row items-center gap-1.5 rounded-md px-1.5 py-1 ${open ? "bg-surface-hover" : "web:hover:bg-surface-hover"}`}
			>
				<Icon name="diff" size="sm" className="text-text-subtle" />
				{numbers
					.filter((number) => number.count > 0)
					.map((number) => (
						<Text
							key={number.word}
							className={`font-mono font-semibold leading-[1.2] text-[length:13px] ${number.tone}`}
						>
							{`${number.sign}${number.count}`}
						</Text>
					))}
			</Pressable>
			{open ? (
				<Popover anchor={container} layer={layer} placement="below-end" onDismiss={close}>
					<View
						role="dialog"
						aria-label="Differences from the before spec"
						className="max-w-[78vw] gap-1.5 rounded-[10px] border border-border-default bg-surface-card px-3.5 py-3 shadow-lg web:w-max"
					>
						{beforeLabel ? (
							<Text className="pb-0.5 font-mono font-semibold tracking-[0.06em] text-[length:11px] text-text-subtle">
								{`Compared with ${beforeLabel}`}
							</Text>
						) : null}
						{numbers.map((number) => (
							<CardLine
								key={number.word}
								value={`${number.sign}${number.count}`}
								tone={number.tone}
								text={`${plural(number.count)} ${number.word}`}
							/>
						))}
						<View className="my-0.5 h-px bg-border-default" />
						<CardLine
							value={`${DIRECTIONS.breaks.arrow} ${counts.breakExistingClients}`}
							tone={DIRECTIONS.breaks.tone}
							text={words.breaksPlural}
						/>
						<CardLine
							value={`${DIRECTIONS.needs.arrow} ${counts.needNewServer}`}
							tone={DIRECTIONS.needs.tone}
							text={words.needsPlural}
						/>
					</View>
				</Popover>
			) : null}
		</View>
	);
}

function CardLine({ value, tone, text }: { value: string; tone: string; text: string }) {
	return (
		<View className="flex-row items-baseline gap-3">
			<Text
				className={`min-w-[4ch] text-right font-mono font-semibold leading-[1.4] text-[length:12.5px] ${tone}`}
			>
				{value}
			</Text>
			<Text className="font-sans font-medium leading-[1.4] text-[length:13px] text-text-body">
				{text}
			</Text>
		</View>
	);
}
