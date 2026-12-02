import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PillButton } from "../../../src/controls";
import { useSideInsets } from "../../../src/side-insets";
import { useAddRoutes } from "../../../src/servers/add-routes";
import { checkCandidate } from "../../../src/servers/candidate";
import { pairingSteps } from "../../../src/servers/pairing-steps";
import { completePairing } from "../../../src/servers/scan-flow";
import { useServers } from "../../../src/servers/ServersProvider";
import { orderedAddresses, type AddressSource } from "../../../src/servers/store";

/** The address sources a link may name; anything else is read as typed by the reader. */
const SOURCES: readonly AddressSource[] = [
	"manual",
	"qr",
	"tailnet-peer",
	"reported",
	"bonjour-lan",
	"bonjour-tailnet",
];

function sourceOf(value: string | undefined): AddressSource {
	return SOURCES.find((source) => source === value) ?? "manual";
}

/**
 * Pair with a server in auth mode `open`: "Pairing with <name>…", then the same steps as a
 * pairing code, with no code (`docs/designs/open-pairing.md`). It starts on its own, because
 * whoever opened it already asked: Add on a found server, a typed or scanned address, a server
 * this phone never paired with, or **Pair again**. A failure shows its message and **Try again**.
 * A server already saved is back where it was opened from once paired; a new one is in the list.
 */
export default function PairOpen() {
	const router = useRouter();
	const routes = useAddRoutes();
	const queryClient = useQueryClient();
	const sideInsets = useSideInsets();
	const params = useLocalSearchParams<{
		serverId?: string;
		name?: string;
		origin?: string;
		source?: string;
	}>();
	const { loaded, servers, probe, addPaired } = useServers();
	const [failure, setFailure] = useState<string | undefined>();
	const begun = useRef(false);
	const { serverId, origin } = params;
	const saved = servers.find((server) => server.id === serverId);
	const name = saved?.label ?? saved?.name ?? params.name ?? "the server";

	const pair = useCallback(async () => {
		setFailure(undefined);
		if (serverId === undefined) {
			setFailure("This server is not named, so there is nothing to pair with.");
			return;
		}
		const origins =
			saved !== undefined
				? orderedAddresses(saved)
				: origin
					? [{ url: origin, source: sourceOf(params.source) }]
					: [];
		const check = await checkCandidate({ origins, expectedId: serverId }, probe);
		if (check.kind === "different") {
			setFailure(
				`${new URL(origins[0]?.url ?? "http://unknown").host} answered as a different server.`,
			);
			return;
		}
		if (check.kind === "unreachable") {
			const cause = check.causes[0]?.cause ?? "no answer";
			setFailure(
				`No mdxserve server answered: ${cause}. Check that the phone can reach it, then try again.`,
			);
			return;
		}
		if (pairingKindOf(check.info.auth) !== "open") {
			setFailure(
				`${check.info.name} no longer pairs without a code. On its computer run mdxserve devices pair, and scan the code it shows.`,
			);
			return;
		}
		const answered = check.answered[0];
		const outcome = await completePairing(
			{ check, origin: answered?.url ?? origins[0]?.url ?? "", code: undefined },
			pairingSteps(addPaired),
		);
		if (outcome.kind === "failed") {
			setFailure(outcome.message);
			return;
		}
		void queryClient.invalidateQueries({ queryKey: [serverId] });
		// A server that was saved is back where it was opened; a new one is in the list.
		if (saved !== undefined) router.back();
		else router.dismissTo(routes.home);
	}, [serverId, origin, params.source, saved, probe, addPaired, queryClient, router, routes.home]);

	const start = useRef(pair);
	start.current = pair;
	useEffect(() => {
		if (!loaded || begun.current) return;
		begun.current = true;
		void start.current();
	}, [loaded]);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="pair-open-content"
		>
			<Stack.Screen options={{ title: "Pair" }} />
			<View style={styles.column}>
				{failure === undefined ? (
					<View style={styles.row}>
						<ActivityIndicator size="small" />
						<Text>{`Pairing with ${name}…`}</Text>
					</View>
				) : (
					<>
						<Text paragraph={true} accessibilityRole="alert">
							{failure}
						</Text>
						<PillButton label="Try again" onPress={() => void pair()} />
					</>
				)}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
	row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
