import { useQueryClient } from "@tanstack/react-query";
import * as Device from "expo-device";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { CandidateCard } from "./CandidateCard";
import type { ConfirmedCandidate } from "./candidate";
import { endSessionAt } from "./end-session";
import { NotEncryptedBadge } from "./NotEncryptedBadge";
import { redeemCode } from "./pair-with";
import { isPlainHttp, PLAIN_HTTP_EXPLANATION } from "./plain-http";
import { closeRealtime } from "./realtime";
import { checkScan, completePairing, type ServerCode } from "./scan-flow";
import { useServers } from "./ServersProvider";
import { useAddRoutes } from "./add-routes";
import { serverSessions } from "./sessions";

/**
 * Where a code read by the scanner, or pasted into Add by address, has got to. The two screens
 * share it, so a pasted pairing link goes through exactly what a scanned one does.
 */
export type CodeStage =
	| { kind: "checking"; host: string }
	/** An address code: Add, as for a found server. */
	| { kind: "confirmed"; check: ConfirmedCandidate }
	/** A pairing code at a server that answered as itself: Pair redeems it. */
	| { kind: "pairable"; check: ConfirmedCandidate; origin: string; code: string; pairing: boolean }
	/** Paired; `plainHttp` when over plain HTTP, which the confirmation says (A5). */
	| { kind: "paired"; name: string; plainHttp: boolean }
	/** An address code's server, added without a card (Add by address). */
	| { kind: "added" }
	/** Nothing was added; `again` tries the same step once more, when that may help. */
	| { kind: "failed"; message: string; again?: () => void };

/** What this phone calls itself in `mdxserve devices`, at most 63 characters. */
function deviceName(): string | undefined {
	const name = Device.deviceName ?? Device.modelName ?? undefined;
	return name === undefined || name.trim() === "" ? undefined : name.trim().slice(0, 63);
}

/**
 * Check a code's address, then Add or Pair (A3). The code lives only in this state, never in
 * navigation params, and is dropped with it.
 */
export function useCodeFlow() {
	const { probe, addConfirmed, addPaired } = useServers();
	const queryClient = useQueryClient();
	const [stage, setStage] = useState<CodeStage | undefined>(undefined);

	/**
	 * Check the code's address. With `confirm` (the scanner) the server's card waits for Pair or
	 * Add; without it (a link pasted and added by the reader) it pairs or adds at once.
	 */
	async function start(code: ServerCode, { confirm }: { confirm: boolean }) {
		setStage({ kind: "checking", host: new URL(code.origin).host });
		const result = await checkScan(code, probe);
		if (result.kind === "pairable") {
			const pairable = { ...result, pairing: false };
			if (confirm) setStage(pairable);
			else await pair(pairable);
		} else if (result.kind === "addable") {
			if (confirm) setStage({ kind: "confirmed", check: result.check });
			else if (add(result.check)) setStage({ kind: "added" });
		} else {
			setStage({
				kind: "failed",
				message: result.message,
				...(result.retry ? { again: () => void start(code, { confirm }) } : {}),
			});
		}
	}

	async function pair(pairable: Extract<CodeStage, { kind: "pairable" }>) {
		setStage({ ...pairable, pairing: true });
		const outcome = await completePairing(pairable, {
			redeem: (check, origin, code) => redeemCode(check, origin, code, deviceName()),
			saveSession: async (serverId, answer, origin) => {
				// The tokens go to the keychain before the server is saved with their address.
				const undo = await serverSessions.save(serverId, answer, origin);
				// A socket from an earlier pairing was closed for good by the server: start a new one.
				closeRealtime(serverId);
				return undo;
			},
			addServer: addPaired,
			endRemotely: endSessionAt,
		});
		if (outcome.kind === "failed") {
			setStage({
				kind: "failed",
				message: outcome.message,
				...(outcome.retry ? { again: () => void pair({ ...pairable, pairing: false }) } : {}),
			});
			return;
		}
		void queryClient.invalidateQueries({ queryKey: [pairable.check.info.id] });
		setStage({ kind: "paired", name: outcome.name, plainHttp: isPlainHttp(pairable.origin) });
	}

	/** Add an address code's server; true when it was added. */
	function add(check: ConfirmedCandidate): boolean {
		const result = addConfirmed(check);
		if (result.kind === "error") {
			setStage({ kind: "failed", message: result.message });
			return false;
		}
		return true;
	}

	return { stage, start, pair, add, reset: () => setStage(undefined) };
}

export type CodeFlow = ReturnType<typeof useCodeFlow>;

/**
 * A code's stage after its address was asked: the server's card with Add or Pair, "Paired
 * with …", or what went wrong with Try again when that may help. `resetLabel` names the way
 * back to reading another code ("Scan again", "Change the address").
 */
export function CodeStageView({
	stage,
	flow,
	resetLabel,
	onReset,
}: {
	stage: Exclude<CodeStage, { kind: "checking" } | { kind: "added" }>;
	flow: CodeFlow;
	resetLabel: string;
	onReset: () => void;
}) {
	const router = useRouter();
	const routes = useAddRoutes();
	const { servers } = useServers();
	const back = (
		<Pressable onPress={onReset} className="rounded-md px-4 py-2">
			<Text weight="semibold">{resetLabel}</Text>
		</Pressable>
	);
	if (stage.kind === "confirmed") {
		const saved = servers.find((server) => server.id === stage.check.info.id);
		return (
			<>
				<CandidateCard
					check={stage.check}
					saved={saved}
					onAdd={() => {
						if (flow.add(stage.check)) router.dismissTo(routes.home);
					}}
				/>
				<View style={styles.actions}>{back}</View>
			</>
		);
	}
	if (stage.kind === "pairable") {
		const { info } = stage.check;
		return (
			<>
				<View className="gap-1 rounded-md border border-border-default bg-surface-card p-4">
					<Text weight="semibold">{info.name}</Text>
					<Text tone="muted">{new URL(stage.origin).host}</Text>
					{isPlainHttp(stage.origin) ? <NotEncryptedBadge /> : null}
					<View className="mt-3 flex-row">
						<Pressable
							onPress={() => void flow.pair(stage)}
							disabled={stage.pairing}
							accessibilityLabel={`Pair with ${info.name}`}
							className="rounded-md bg-surface-accent-soft px-4 py-2"
						>
							<Text weight="semibold" tone="accent">
								{stage.pairing ? "Pairing…" : "Pair"}
							</Text>
						</Pressable>
					</View>
				</View>
				<View style={styles.actions}>{back}</View>
			</>
		);
	}
	if (stage.kind === "paired") {
		return (
			<>
				<Text weight="semibold" accessibilityRole="alert">{`Paired with ${stage.name}`}</Text>
				{stage.plainHttp ? (
					<Text size="sm" tone="muted" paragraph={true}>
						{PLAIN_HTTP_EXPLANATION}
					</Text>
				) : null}
				<View style={styles.actions}>
					<Pressable
						onPress={() => router.dismissTo(routes.home)}
						className="rounded-md bg-surface-accent-soft px-4 py-2"
					>
						<Text weight="semibold" tone="accent">
							Done
						</Text>
					</Pressable>
				</View>
			</>
		);
	}
	return (
		<>
			<Text paragraph={true} accessibilityRole="alert">
				{stage.message}
			</Text>
			<View style={styles.actions}>
				{stage.again === undefined ? null : (
					<Pressable onPress={stage.again} className="rounded-md bg-surface-accent-soft px-4 py-2">
						<Text weight="semibold" tone="accent">
							Try again
						</Text>
					</Pressable>
				)}
				<Pressable
					onPress={onReset}
					className={`rounded-md px-4 py-2 ${stage.again === undefined ? "bg-surface-accent-soft" : ""}`}
				>
					<Text weight="semibold" tone={stage.again === undefined ? "accent" : "body"}>
						{resetLabel}
					</Text>
				</Pressable>
			</View>
		</>
	);
}

/** "Checking <host>…" while a code's address is asked. */
export function CheckingRow({ host }: { host: string }) {
	return (
		<View style={styles.actions}>
			<ActivityIndicator size="small" />
			<Text tone="muted">{`Checking ${host}…`}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	actions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
