import { parseScannedCode } from "@mdxserve/shared/pairing";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import {
	CheckingRow,
	CodeStageView,
	isConfirmation,
	useCodeFlow,
} from "../../../src/servers/code-flow";
import { PillButton } from "../../../src/controls";
import { useSideInsets } from "../../../src/side-insets";
import { useAddRoutes } from "../../../src/servers/add-routes";
import { refuseSampleAddress } from "../../../src/sample-server/identity";

/** How long "That code is not an mdxserve address." stays up while scanning goes on (S2). */
const NOTICE_MS = 3000;

/**
 * Pair with a server, or add one, by scanning the code `mdxserve pair` prints (A3). A pairing
 * code names an address and a one-time code: the app asks that address for `getServerInfo`,
 * shows what answered (its name, host, and "Not encrypted" over plain HTTP), and redeems the
 * code only when the reader taps Pair. An address code (a server that needs no pairing) names
 * the server's id, and Add is offered only when the address answers with it (I1). Frames never
 * leave the device: only the decoded text is used. "Add manually" is there in every state.
 */
export default function ScanServer() {
	const router = useRouter();
	const routes = useAddRoutes();
	const flow = useCodeFlow();
	const [permission, requestPermission, getPermission] = useCameraPermissions();
	// The camera runs only while this screen is the one on view: another tab keeps it mounted.
	const focused = useIsFocused();
	const [notice, setNotice] = useState<string | undefined>();
	const [cameraError, setCameraError] = useState<string | undefined>();
	const lastCode = useRef<string | undefined>(undefined);
	const sideInsets = useSideInsets();
	const { stage } = flow;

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
		if (notice === undefined) return;
		const timer = setTimeout(() => setNotice(undefined), NOTICE_MS);
		return () => clearTimeout(timer);
	}, [notice]);

	async function scanned({ data }: BarcodeScanningResult) {
		// A code still in view is read many times a second.
		if (data === lastCode.current) return;
		lastCode.current = data;
		const scannedCode = refuseSampleAddress(parseScannedCode(data));
		if (scannedCode.kind === "error") {
			setNotice(scannedCode.message);
			return;
		}
		setNotice(undefined);
		await flow.start(scannedCode, { confirm: true });
	}

	function scanAgain() {
		lastCode.current = undefined;
		flow.reset();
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
					<View style={styles.stack}>
						<PillButton label="Open Settings" onPress={() => void Linking.openSettings()} />
						<Pressable onPress={() => router.back()} style={styles.textAction}>
							<Text weight="semibold">Back</Text>
						</Pressable>
					</View>
				</>
			);
		}
		if (cameraError !== undefined) {
			return <Text paragraph={true}>{`The camera could not start: ${cameraError}`}</Text>;
		}
		if (stage?.kind === "failed") {
			return (
				<CodeStageView stage={stage} flow={flow} resetLabel="Scan again" onReset={scanAgain} />
			);
		}
		return (
			<>
				<View style={styles.camera} className="rounded-2xl bg-surface-inverse">
					{focused ? (
						<CameraView
							style={StyleSheet.absoluteFill}
							facing="back"
							barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
							// No codes are read while an address is being checked.
							onBarcodeScanned={stage === undefined ? (result) => void scanned(result) : undefined}
							onMountError={(error) => setCameraError(error.message)}
							testID="qr-camera"
						/>
					) : null}
				</View>
				{stage?.kind === "checking" ? (
					<CheckingRow host={stage.host} />
				) : (
					<Text
						tone={notice === undefined ? "muted" : "body"}
						accessibilityRole={notice === undefined ? undefined : "alert"}
					>
						{notice ?? "Point the camera at the code mdxserve pair prints."}
					</Text>
				)}
			</>
		);
	}

	// A server answered: the confirmation page fills the screen.
	if (isConfirmation(stage)) {
		return (
			<>
				<Stack.Screen options={{ title: "Scan a code" }} />
				<CodeStageView stage={stage} flow={flow} resetLabel="Scan again" onReset={scanAgain} />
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
			<View style={styles.column}>
				{body()}
				{/* Below everything, so it never covers the camera's view of a code. */}
				<Pressable
					role="link"
					onPress={() => router.push(routes.addAddress)}
					accessibilityLabel="Add manually"
					accessibilityHint="Type or paste the server's address or pairing link"
					className="min-h-[44px] items-center justify-center self-center px-4"
				>
					<Text weight="semibold" tone="accent">
						Add manually
					</Text>
				</Pressable>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	// Capped and centred, so an unfolded display does not get a camera as wide as itself.
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
	camera: { width: "100%", aspectRatio: 1, overflow: "hidden" },
	stack: { gap: 4 },
	textAction: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
