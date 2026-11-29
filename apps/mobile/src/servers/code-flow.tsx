import { useQueryClient } from "@tanstack/react-query";
import * as Device from "expo-device";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { ConfirmServer } from "./ConfirmServer";
import type { ConfirmedCandidate } from "./candidate";
import { endSessionAt } from "./end-session";
import { redeemCode } from "./pair-with";
import { closeRealtime } from "./realtime";
import { checkScan, completePairing, type ServerCode } from "./scan-flow";
import { useServers } from "./ServersProvider";
import { useAddRoutes } from "./add-routes";
import { serverSessions } from "./sessions";
import { TREE_SCHEMA_VERSION } from "./tree-schema";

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
	/** Paired, at `origin`; plain HTTP there is said with the confirmation (A5). */
	| { kind: "paired"; name: string; origin: string; permissions: Permissions }
	/** An address code's server, added without a card (Add by address). */
	| { kind: "added" }
	/**
	 * Nothing was added; `again` tries the same step once more, when that may help. `server` when
	 * it failed on the confirmation page (pairing), which then stays up with the message.
	 */
	| { kind: "failed"; message: string; again?: () => void; server?: ServerShown };

type Permissions = ConfirmedCandidate["info"]["permissions"];

/** The server a confirmation page is about. */
interface ServerShown {
	name: string;
	origin: string;
	permissions: Permissions;
}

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
		const { info } = pairable.check;
		if (outcome.kind === "failed") {
			setStage({
				kind: "failed",
				message: outcome.message,
				server: { name: info.name, origin: pairable.origin, permissions: info.permissions },
				...(outcome.retry ? { again: () => void pair({ ...pairable, pairing: false }) } : {}),
			});
			return;
		}
		void queryClient.invalidateQueries({ queryKey: [info.id] });
		setStage({
			kind: "paired",
			name: outcome.name,
			origin: pairable.origin,
			permissions: info.permissions,
		});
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

/** Whether a stage is shown on the confirmation page, which then fills the screen. */
export function isConfirmation(
	stage: CodeStage | undefined,
): stage is Exclude<CodeStage, { kind: "checking" } | { kind: "added" }> {
	if (stage === undefined) return false;
	if (stage.kind === "failed") return stage.server !== undefined;
	return stage.kind === "confirmed" || stage.kind === "pairable" || stage.kind === "paired";
}

/**
 * A code's stage after its address was asked: the confirmation page (Add or Pair, pairing, a
 * failure while pairing, "Paired with …"), or what went wrong with the address, with Try again
 * when that may help. `resetLabel` names the way back to reading another code ("Scan again",
 * "Change the address"); Cancel on the confirmation page does the same.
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
	const home = () => router.dismissTo(routes.home);
	if (stage.kind === "confirmed") {
		const { info, answered } = stage.check;
		const saved = servers.find((server) => server.id === info.id);
		const alreadyAdded =
			saved !== undefined &&
			answered.every((origin) => saved.addresses.some((address) => address.url === origin.url));
		return (
			<ConfirmServer
				verb="add"
				name={info.name}
				origin={answered[0]?.url ?? ""}
				permissions={info.permissions}
				state={alreadyAdded ? { kind: "done" } : { kind: "ready" }}
				note={
					info.treeSchemaVersion > TREE_SCHEMA_VERSION
						? "Update the app to read this server."
						: undefined
				}
				onConfirm={() => {
					if (flow.add(stage.check)) home();
				}}
				onCancel={onReset}
				onDone={home}
				onRetry={onReset}
			/>
		);
	}
	if (stage.kind === "pairable") {
		const { info } = stage.check;
		return (
			<ConfirmServer
				verb="pair"
				name={info.name}
				origin={stage.origin}
				permissions={info.permissions}
				state={stage.pairing ? { kind: "busy" } : { kind: "ready" }}
				note={
					info.treeSchemaVersion > TREE_SCHEMA_VERSION
						? "Update the app to read this server."
						: undefined
				}
				onConfirm={() => void flow.pair(stage)}
				onCancel={onReset}
				onDone={home}
				onRetry={onReset}
			/>
		);
	}
	if (stage.kind === "paired") {
		return (
			<ConfirmServer
				verb="pair"
				name={stage.name}
				origin={stage.origin}
				permissions={stage.permissions}
				state={{ kind: "done" }}
				onConfirm={home}
				onCancel={home}
				onDone={home}
				onRetry={home}
			/>
		);
	}
	if (stage.server !== undefined) {
		const { again } = stage;
		return (
			<ConfirmServer
				verb="pair"
				name={stage.server.name}
				origin={stage.server.origin}
				permissions={stage.server.permissions}
				state={{ kind: "failed", message: stage.message, retry: again !== undefined }}
				onConfirm={() => again?.()}
				onCancel={onReset}
				onDone={home}
				onRetry={() => again?.()}
			/>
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
