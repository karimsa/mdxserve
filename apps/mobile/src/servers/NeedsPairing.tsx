import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PillButton } from "../controls";
import { pairOpenForSaved, useAddRoutes } from "./add-routes";
import { NeedsPairingError } from "./server-query";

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
	const pairOnItsOwn = firstContact(error);
	usePairOnFirstContact([error]);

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

/** An `open` server this phone never paired with: it pairs on its own, without a press. */
function firstContact(error: unknown): boolean {
	return (
		error instanceof NeedsPairingError &&
		pairingKindOf(error.server.auth) === "open" &&
		error.server.pairedAt === undefined
	);
}

/**
 * Opens `pair-open` for the first of `errors` that names an `open` server this phone never
 * paired with, once per server while the screen is mounted. A server whose pairing ended never
 * pairs on its own: the reader presses **Pair again**.
 */
export function usePairOnFirstContact(errors: readonly unknown[]): void {
	const router = useRouter();
	const routes = useAddRoutes();
	const opened = useRef(new Set<string>());
	const next = errors.find(
		(error): error is NeedsPairingError =>
			error instanceof NeedsPairingError &&
			firstContact(error) &&
			!opened.current.has(error.server.id),
	);
	useEffect(() => {
		if (next === undefined || opened.current.has(next.server.id)) return;
		opened.current.add(next.server.id);
		router.push(pairOpenForSaved(routes, next.server));
	}, [next, router, routes]);
}
