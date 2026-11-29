import { Fragment, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import type { FoundRow } from "./found";
import { NotEncryptedBadge } from "../servers/NotEncryptedBadge";

/** Rows in one rounded card, with a hairline between them. */
export function Card({ children }: { children: ReactNode }) {
	return (
		<View className="overflow-hidden rounded-2xl border border-border-default bg-surface-card">
			{children}
		</View>
	);
}

/** A section's heading, with "Looking…" at its trailing edge while it is still looking. */
export function SectionHeader({ title, looking }: { title: string; looking: boolean }) {
	return (
		<View style={styles.header}>
			<Text size="sm" weight="semibold" tone="muted" accessibilityRole="header">
				{title}
			</Text>
			{looking ? (
				<Text size="sm" tone="muted" accessibilityLiveRegion="polite">
					Looking…
				</Text>
			) : null}
		</View>
	);
}

function detail(row: FoundRow): string {
	switch (row.status.kind) {
		case "addable":
			return row.needsPairing
				? `${row.host} · Needs pairing`
				: `${row.host} · ${row.permissions === "restricted" ? "restricted" : "full permissions"}`;
		case "added":
			return `${row.host} · ${row.permissions === "restricted" ? "restricted" : "full permissions"}`;
		case "different":
			return `${row.host} answered as a different server`;
		case "unreachable":
			return row.status.tailscale
				? "Turn on Tailscale on this phone to reach it"
				: `${row.host} is not answering this phone`;
	}
}

/**
 * One found server: its name, host and permissions, and Add, or Pair for a server that needs
 * pairing, or "Added" when it is saved; "Not encrypted" for a plain HTTP address (A5).
 */
function FoundServerRow({
	row,
	onAdd,
	onPair,
}: {
	row: FoundRow;
	onAdd: (row: FoundRow) => void;
	onPair: (row: FoundRow) => void;
}) {
	return (
		<View style={styles.row} accessible={row.status.kind !== "addable"}>
			<View style={styles.grow}>
				<Text weight="semibold" numberOfLines={1}>
					{row.name}
				</Text>
				<Text size="sm" tone="muted" numberOfLines={2}>
					{detail(row)}
				</Text>
				{row.insecure ? <NotEncryptedBadge /> : null}
			</View>
			{row.status.kind === "addable" && row.needsPairing ? (
				<Pressable
					onPress={() => onPair(row)}
					accessibilityLabel={`Pair with ${row.name}`}
					className="rounded-full bg-surface-accent px-4 py-2"
				>
					<Text size="sm" weight="bold" className="text-white">
						Pair
					</Text>
				</Pressable>
			) : null}
			{row.status.kind === "addable" && !row.needsPairing ? (
				<Pressable
					onPress={() => onAdd(row)}
					accessibilityLabel={`Add ${row.name}`}
					className="rounded-full bg-surface-accent px-4 py-2"
				>
					<Text size="sm" weight="bold" className="text-white">
						Add
					</Text>
				</Pressable>
			) : null}
			{row.status.kind === "added" ? (
				<Text size="sm" weight="semibold" tone="muted">
					Added
				</Text>
			) : null}
		</View>
	);
}

/** The rows of one section in a card. */
export function FoundList({
	rows,
	onAdd,
	onPair,
}: {
	rows: FoundRow[];
	onAdd: (row: FoundRow) => void;
	onPair: (row: FoundRow) => void;
}) {
	return (
		<Card>
			{rows.map((row, index) => (
				<Fragment key={row.key}>
					{index === 0 ? null : <View style={styles.hairline} className="bg-border-default" />}
					<FoundServerRow row={row} onAdd={onAdd} onPair={onPair} />
				</Fragment>
			))}
		</Card>
	);
}

const styles = StyleSheet.create({
	header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	grow: { flex: 1, minWidth: 0, gap: 2 },
	hairline: { height: StyleSheet.hairlineWidth, marginLeft: 14 },
});
