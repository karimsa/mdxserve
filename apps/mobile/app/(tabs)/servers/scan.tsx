import { parseScannedCode } from "@mdxserve/shared/pairing";
import * as Device from "expo-device";
import { useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { CandidateCard } from "../../../src/servers/CandidateCard";
import type { ConfirmedCandidate } from "../../../src/servers/candidate";
import { checkScan, completePairing, type ServerCode } from "../../../src/servers/scan-flow";
import { endSessionAt } from "../../../src/servers/end-session";
import { useServers } from "../../../src/servers/ServersProvider";
import { useSideInsets } from "../../../src/side-insets";
import { NotEncryptedBadge } from "../../../src/servers/NotEncryptedBadge";
import { isPlainHttp } from "../../../src/servers/plain-http";
import { redeemCode } from "../../../src/servers/pair-with";
import { serverSessions } from "../../../src/servers/sessions";
import { closeRealtime } from "../../../src/servers/realtime";

/** How long "That code is not an mdxserve address." stays up while scanning goes on (S2). */
const NOTICE_MS = 3000;

type Stage =
	| { kind: "scanning"; notice: string | undefined }
	| { kind: "checking"; host: string }
	/** An address code: Add, as for a found server. */
	| { kind: "confirmed"; check: ConfirmedCandidate }
	/** A pairing code at a server that answered as itself: Pair redeems it. */
	| { kind: "pairable"; check: ConfirmedCandidate; origin: string; code: string; pairing: boolean }
	| { kind: "paired"; name: string }
	/** Nothing was added; `again` tries the same step once more, when that may help. */
	| { kind: "failed"; message: string; again?: () => void };

/** What this phone calls itself in `mdxserve devices`, at most 63 characters. */
function deviceName(): string | undefined {
	const name = Device.deviceName ?? Device.modelName ?? undefined;
	return name === undefined || name.trim() === "" ? undefined : name.trim().slice(0, 63);
}

const SCANNING: Stage = { kind: "scanning", notice: undefined };

/**
 * Pair with a server, or add one, by scanning the code `mdxserve pair` prints (A3). A pairing
 * code names an address and a one-time code: the app asks that address for `getServerInfo`,
 * shows what answered (its name, host, and "Not encrypted" over plain HTTP), and redeems the
 * code only when the reader taps Pair. An address code (a server that needs no pairing) names
 * the server's id, and Add is offered only when the address answers with it (I1). Frames never
 * leave the device: only the decoded text is used.
 */
export default function ScanServer() {
	const router = useRouter();
	const { probe, servers, addConfirmed, markPaired } = useServers();
	const queryClient = useQueryClient();
	const [permission, requestPermission, getPermission] = useCameraPermissions();
	// The camera runs only while this screen is the one on view: another tab keeps it mounted.
	const focused = useIsFocused();
	const [stage, setStage] = useState<Stage>(SCANNING);
	const [cameraError, setCameraError] = useState<string | undefined>();
	const lastCode = useRef<string | undefined>(undefined);
	const sideInsets = useSideInsets();

	// The system asks the first time; after a refusal iOS never asks again.
	const canAsk = permission !== null && !permission.granted && permission.canAskAgain;
	useEffect(() => {
		if (canAsk) void requestPermission();
	}, [canAsk, requestPermission]);

	// Back from Settings, where the reader may have allowed the camera: read the permission again.
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") void getPermission();
		});
		return () => subscription.remove();
	}, [getPermission]);

	useEffect(() => {
		if (stage.kind !== "scanning" || stage.notice === undefined) return;
		const timer = setTimeout(() => setStage(SCANNING), NOTICE_MS);
		return () => clearTimeout(timer);
	}, [stage]);

	async function scanned({ data }: BarcodeScanningResult) {
		// A code still in view is read many times a second.
		if (data === lastCode.current) return;
		lastCode.current = data;
		const scannedCode = parseScannedCode(data);
		if (scannedCode.kind === "error") {
			setStage({ kind: "scanning", notice: scannedCode.message });
			return;
		}
		await checkCode(scannedCode);
	}

	async function checkCode(scannedCode: ServerCode) {
		setStage({ kind: "checking", host: new URL(scannedCode.origin).host });
		const result = await checkScan(scannedCode, probe);
		if (result.kind === "pairable") setStage({ ...result, pairing: false });
		else if (result.kind === "addable") setStage({ kind: "confirmed", check: result.check });
		else {
			setStage({
				kind: "failed",
				message: result.message,
				...(result.retry ? { again: () => void checkCode(scannedCode) } : {}),
			});
		}
	}

	async function pair(stageNow: Extract<Stage, { kind: "pairable" }>) {
		setStage({ ...stageNow, pairing: true });
		const outcome = await completePairing(stageNow, {
			redeem: (check, origin, code) => redeemCode(check, origin, code, deviceName()),
			saveSession: async (serverId, answer, origin) => {
				// The tokens go to the keychain before the server is saved with their address.
				await serverSessions.save(serverId, answer, origin);
				// A socket from an earlier pairing was closed for good by the server: start a new one.
				closeRealtime(serverId);
			},
			forgetSession: (serverId) => serverSessions.forget(serverId),
			addServer: addConfirmed,
			markPaired,
			endRemotely: endSessionAt,
		});
		if (outcome.kind === "failed") {
			setStage({
				kind: "failed",
				message: outcome.message,
				...(outcome.retry ? { again: () => void pair({ ...stageNow, pairing: false }) } : {}),
			});
			return;
		}
		void queryClient.invalidateQueries({ queryKey: [stageNow.check.info.id] });
		setStage({ kind: "paired", name: outcome.name });
	}

	function scanAgain() {
		lastCode.current = undefined;
		setStage(SCANNING);
	}

	function add(check: ConfirmedCandidate) {
		const result = addConfirmed(check);
		if (result.kind === "error") {
			setStage({ kind: "failed", message: result.message });
			return;
		}
		router.dismissTo("/servers");
	}

	function body() {
		if (permission === null || canAsk) return <ActivityIndicator />;
		if (!permission.granted) {
			return (
				<>
					<Text paragraph={true}>
						mdxserve cannot use the camera. Allow it in Settings to scan a code, or type the
						address.
					</Text>
					<View style={styles.actions}>
						<Pressable
							onPress={() => void Linking.openSettings()}
							className="rounded-md bg-surface-accent-soft px-4 py-2"
						>
							<Text weight="semibold" tone="accent">
								Open Settings
							</Text>
						</Pressable>
						<Pressable onPress={() => router.back()} className="rounded-md px-4 py-2">
							<Text weight="semibold">Back</Text>
						</Pressable>
					</View>
				</>
			);
		}
		if (cameraError !== undefined) {
			return <Text paragraph={true}>{`The camera could not start: ${cameraError}`}</Text>;
		}
		if (stage.kind === "confirmed") {
			const saved = servers.find((server) => server.id === stage.check.info.id);
			return (
				<>
					<CandidateCard check={stage.check} saved={saved} onAdd={() => add(stage.check)} />
					<View style={styles.actions}>
						<Pressable onPress={scanAgain} className="rounded-md px-4 py-2">
							<Text weight="semibold">Scan again</Text>
						</Pressable>
					</View>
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
								onPress={() => void pair(stage)}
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
					<View style={styles.actions}>
						<Pressable onPress={scanAgain} className="rounded-md px-4 py-2">
							<Text weight="semibold">Scan again</Text>
						</Pressable>
					</View>
				</>
			);
		}
		if (stage.kind === "paired") {
			return (
				<>
					<Text weight="semibold" accessibilityRole="alert">{`Paired with ${stage.name}`}</Text>
					<View style={styles.actions}>
						<Pressable
							onPress={() => router.dismissTo("/servers")}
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
		if (stage.kind === "failed") {
			return (
				<>
					<Text paragraph={true} accessibilityRole="alert">
						{stage.message}
					</Text>
					<View style={styles.actions}>
						{stage.again === undefined ? null : (
							<Pressable
								onPress={stage.again}
								className="rounded-md bg-surface-accent-soft px-4 py-2"
							>
								<Text weight="semibold" tone="accent">
									Try again
								</Text>
							</Pressable>
						)}
						<Pressable
							onPress={scanAgain}
							className={`rounded-md px-4 py-2 ${stage.again === undefined ? "bg-surface-accent-soft" : ""}`}
						>
							<Text weight="semibold" tone={stage.again === undefined ? "accent" : "body"}>
								Scan again
							</Text>
						</Pressable>
					</View>
				</>
			);
		}
		return (
			<>
				<View style={styles.camera} className="rounded-md bg-surface-inverse">
					{focused ? (
						<CameraView
							style={StyleSheet.absoluteFill}
							facing="back"
							barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
							// No codes are read while an address is being checked.
							onBarcodeScanned={
								stage.kind === "scanning" ? (result) => void scanned(result) : undefined
							}
							onMountError={(error) => setCameraError(error.message)}
							testID="qr-camera"
						/>
					) : null}
				</View>
				{stage.kind === "checking" ? (
					<View style={styles.actions}>
						<ActivityIndicator size="small" />
						<Text tone="muted">{`Checking ${stage.host}…`}</Text>
					</View>
				) : (
					<Text
						tone={stage.notice === undefined ? "muted" : "body"}
						accessibilityRole={stage.notice === undefined ? undefined : "alert"}
					>
						{stage.notice ?? "Point the camera at the code mdxserve pair prints."}
					</Text>
				)}
			</>
		);
	}

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="scan-server-content"
		>
			<Stack.Screen options={{ title: "Scan a code" }} />
			<View style={styles.column}>{body()}</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	// Capped and centred, so an unfolded display does not get a camera as wide as itself.
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
	camera: { width: "100%", aspectRatio: 1, overflow: "hidden" },
	actions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
