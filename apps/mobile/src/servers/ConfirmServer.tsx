import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Heading, Text } from "@mdxserve/ui/primitives/Text";
import { useSideInsets } from "../side-insets";
import { NotEncryptedBadge } from "./NotEncryptedBadge";
import { isPlainHttp, PLAIN_HTTP_EXPLANATION } from "./plain-http";

/** Pair redeems a code; Add saves a server that needs no pairing (an address code). */
type Verb = "pair" | "add";

export type ConfirmState =
	| { kind: "ready" }
	/** Pairing: the code was sent, and cannot be called back. */
	| { kind: "busy" }
	/** `retry` when asking again may help; the message takes the sentence's place. */
	| { kind: "failed"; message: string; retry: boolean }
	| { kind: "done" };

/**
 * What saying yes gives this phone, true for the server at hand: a full server lets it read,
 * edit, comment and move documents to the Trash; a restricted one only read. A server that
 * needs no pairing is open to anyone who can reach it.
 * @internal Exported for its tests.
 */
export function consequence(verb: Verb, permissions: ServerInfo["permissions"]): string {
	if (verb === "pair") {
		return permissions === "full"
			? "This phone will be able to read, edit and comment on the documents this server shares, and move them to the Trash, until you unpair it."
			: "This phone will be able to read the documents this server shares, until you unpair it.";
	}
	return permissions === "full"
		? "It needs no pairing: this phone, and anyone else who can reach it, can read and change its documents."
		: "It needs no pairing: this phone, and anyone else who can reach it, can read its documents.";
}

/**
 * The page before a server is paired or added (option 1): the server centred in the space
 * above the buttons, a tile, "Pair with <name>?", its address, a "Not encrypted" line for
 * plain HTTP, and one sentence on what saying yes gives this phone; at the bottom, Pair (or
 * Add) and Cancel. The same page shows it pairing, why it failed (in the sentence's place), and
 * that it is done. The scanner, an opened link and Add by address all use it.
 */
export function ConfirmServer({
	verb,
	name,
	origin,
	permissions,
	state,
	note,
	onConfirm,
	onCancel,
	onDone,
	onRetry,
}: {
	verb: Verb;
	name: string;
	origin: string;
	permissions: ServerInfo["permissions"];
	state: ConfirmState;
	/** A further line under the sentence, such as an app too old for the server. */
	note?: string;
	onConfirm: () => void;
	onCancel: () => void;
	onDone: () => void;
	onRetry: () => void;
}) {
	const plainHttp = isPlainHttp(origin);
	const action = verb === "pair" ? "Pair" : "Add";
	const heading =
		state.kind === "done"
			? `${verb === "pair" ? "Paired with" : "Added"} ${name}`
			: `${verb === "pair" ? "Pair with" : "Add"} ${name}?`;
	let message: { text: string; alert: boolean };
	if (state.kind === "failed") message = { text: state.message, alert: true };
	else if (state.kind === "done") {
		message = {
			text: plainHttp ? PLAIN_HTTP_EXPLANATION : "Its documents are in your Library now.",
			alert: true,
		};
	} else message = { text: consequence(verb, permissions), alert: false };

	return (
		<VisibleArea
			buttons={
				<>
					{state.kind === "done" ? (
						<Primary label="Done" onPress={onDone} />
					) : state.kind === "failed" ? (
						// Kept empty, so Cancel and the server above stay where they were.
						<View style={styles.primary} />
					) : (
						<Primary
							label={state.kind === "busy" ? "Pairing…" : action}
							accessibilityLabel={
								state.kind === "busy"
									? undefined
									: `${action === "Pair" ? "Pair with" : "Add"} ${name}`
							}
							busy={state.kind === "busy"}
							onPress={onConfirm}
						/>
					)}
					{state.kind === "done" ? (
						<View style={styles.cancel} />
					) : (
						<Pressable
							onPress={onCancel}
							// While pairing, the code is already with the server and cannot be called back.
							disabled={state.kind === "busy"}
							accessibilityState={{ disabled: state.kind === "busy" }}
							style={styles.cancel}
							className={state.kind === "busy" ? "opacity-50" : ""}
						>
							<Text weight="semibold" tone="muted">
								Cancel
							</Text>
						</Pressable>
					)}
				</>
			}
		>
			<View
				className="items-center justify-center rounded-[20px] border border-border-default bg-surface-card"
				style={styles.tile}
			>
				<Icon
					name={state.kind === "done" ? "check" : "server"}
					size={32}
					className="text-text-accent"
				/>
			</View>
			<View style={styles.titles}>
				<Heading level={2} className="text-center">
					{heading}
				</Heading>
				<Text tone="muted" className="text-center" numberOfLines={2}>
					{new URL(origin).host}
				</Text>
			</View>
			{plainHttp && state.kind !== "done" ? (
				// The badge sits at the start of its row; this row is centred.
				<View>
					<NotEncryptedBadge />
				</View>
			) : null}
			{/* One slot for the sentence, a failure or the outcome, so the page does not jump. */}
			<View style={styles.slot}>
				<Text
					size="sm"
					tone={message.alert && state.kind === "failed" ? "body" : "muted"}
					paragraph={true}
					className="text-center"
					accessibilityRole={message.alert ? "alert" : undefined}
				>
					{message.text}
				</Text>
				{state.kind === "failed" && state.retry ? (
					<Pressable onPress={onRetry} style={styles.retry}>
						<Text weight="semibold" tone="accent">
							Try again
						</Text>
					</Pressable>
				) : null}
				{note === undefined || state.kind === "done" ? null : (
					<Text size="sm" paragraph={true} className="text-center">
						{note}
					</Text>
				)}
			</View>
		</VisibleArea>
	);
}

function Primary({
	label,
	accessibilityLabel,
	busy = false,
	onPress,
}: {
	label: string;
	accessibilityLabel?: string;
	busy?: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			disabled={busy}
			accessibilityLabel={accessibilityLabel ?? label}
			accessibilityState={{ disabled: busy, busy }}
			style={styles.primary}
			className="rounded-full bg-surface-accent"
		>
			{busy ? <ActivityIndicator size="small" color="white" /> : null}
			<Text weight="bold" className="text-white">
				{label}
			</Text>
		</Pressable>
	);
}

/** Space under the buttons, above the home indicator or the tab bar. */
const BELOW_BUTTONS = 8;

/**
 * The page's frame: the server, centred in what can be seen between the bar and the buttons,
 * scrolling only when it cannot fit (large text), and the buttons pinned below it. The provider
 * here reads this view's own safe area from UIKit, which counts exactly what overlaps it: the
 * header above, and below the home indicator, or the tab bar where it is at the bottom; the
 * vertical bar of a folded Duo at the side. Nothing is left to the scroll view to inset, so the
 * centred part is exactly as tall as what shows of it and cannot scroll when it fits.
 */
function VisibleArea({ buttons, children }: { buttons: ReactNode; children: ReactNode }) {
	return (
		<SafeAreaProvider style={styles.fill}>
			<Padded buttons={buttons}>{children}</Padded>
		</SafeAreaProvider>
	);
}

function Padded({ buttons, children }: { buttons: ReactNode; children: ReactNode }) {
	const insets = useSafeAreaInsets();
	const sideInsets = useSideInsets();
	return (
		<View
			testID="confirm-server"
			style={[
				styles.fill,
				sideInsets,
				{ paddingTop: insets.top, paddingBottom: insets.bottom + BELOW_BUTTONS },
			]}
		>
			<ScrollView
				contentInsetAdjustmentBehavior="never"
				style={styles.fill}
				contentContainerStyle={styles.centre}
				testID="confirm-server-scroll"
			>
				{children}
			</ScrollView>
			<View style={styles.buttons} testID="confirm-server-buttons">
				{buttons}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	// At least as tall as the scroll view, so the server sits centred in it; taller only when
	// the text is too large to fit, and then it scrolls.
	centre: {
		flexGrow: 1,
		width: "100%",
		maxWidth: 480,
		alignSelf: "center",
		alignItems: "center",
		justifyContent: "center",
		gap: 16,
		paddingVertical: 16,
	},
	tile: { width: 72, height: 72 },
	titles: { alignItems: "center", gap: 6 },
	slot: { minHeight: 66, maxWidth: 320, gap: 6, alignItems: "center" },
	// A readable width on a wide (unfolded) display.
	buttons: { gap: 4, width: "100%", maxWidth: 480, alignSelf: "center" },
	retry: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
	primary: {
		minHeight: 50,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
	},
	cancel: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
