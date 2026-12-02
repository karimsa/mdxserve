import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PillButton } from "../controls";
import { pairOpenForSaved, useAddRoutes } from "./add-routes";
import type { NeedsPairingError } from "./server-query";

/**
 * What a screen shows in place of a server's content when this phone holds no session with it.
 * Auth mode `code` says how to pair at the computer. For `open`, a server this phone never paired
 * with is paired with on its own, through `pair-open`; one whose pairing ended says so, and
 * pairs again only when the reader presses **Pair again**.
 */
export function NeedsPairing({ error }: { error: NeedsPairingError }) {
	const router = useRouter();
	const routes = useAddRoutes();
	const { server } = error;
	const open = pairingKindOf(server.auth) === "open";
	const pairOnItsOwn = open && server.pairedAt === undefined;
	const begun = useRef(false);

	useEffect(() => {
		if (!pairOnItsOwn || begun.current) return;
		begun.current = true;
		router.push(pairOpenForSaved(routes, server));
	}, [pairOnItsOwn, router, routes, server]);

	if (!open || pairOnItsOwn) {
		return (
			<Text paragraph={true} accessibilityRole="alert">
				{error.message}
			</Text>
		);
	}
	return (
		<View className="gap-3">
			<Text paragraph={true} accessibilityRole="alert">
				{error.message}
			</Text>
			<PillButton
				label="Pair again"
				onPress={() => router.push(pairOpenForSaved(routes, server))}
			/>
		</View>
	);
}
