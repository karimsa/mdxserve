import { BONJOUR_TYPE } from "@mdxserve/shared/discovery";
import { useEffect, useState } from "react";
import { z } from "zod";
import { BonjourBrowser, type BonjourBrowserNative } from "../../modules/bonjour-browser";
import type { BonjourService } from "./found";

/** What browsing the local network gives the screen. */
export type BonjourState =
	/** No native module: Expo Go, Android, tests. */
	| { kind: "unavailable" }
	/** Not on screen, or the app is in the background. */
	| { kind: "idle" }
	| { kind: "browsing"; services: BonjourService[] }
	/** The reader refused local network access; iOS never asks again. */
	| { kind: "denied" }
	| { kind: "failed"; message: string };

const servicesSchema = z.array(
	z.object({ name: z.string().max(255), txt: z.record(z.string(), z.string()) }),
);

/**
 * The list in an `onServices` event, or an error that says what was wrong with it. The native
 * side sends JSON so a decoding problem is never silent.
 * @internal Exported for its tests.
 */
export function parseServices(
	json: string,
): { kind: "ok"; services: BonjourService[] } | { kind: "error"; message: string } {
	let value: unknown;
	try {
		value = JSON.parse(json);
	} catch {
		return { kind: "error", message: "The browser sent something that is not JSON." };
	}
	const parsed = servicesSchema.safeParse(value);
	return parsed.success
		? { kind: "ok", services: parsed.data }
		: {
				kind: "error",
				message: `The browser's list did not decode: ${parsed.error.issues[0]?.message ?? "unknown"}`,
			};
}

/**
 * Browse for `_mdxserve._tcp` while `active`, through `native` (the app's Expo module; null in
 * Expo Go). Browsing stops when `active` turns false or the screen goes away (L2).
 */
export function useBonjour(
	active: boolean,
	native: BonjourBrowserNative | null = BonjourBrowser,
): BonjourState {
	const [state, setState] = useState<BonjourState>(
		native === null ? { kind: "unavailable" } : { kind: "idle" },
	);
	useEffect(() => {
		if (native === null) {
			setState({ kind: "unavailable" });
			return undefined;
		}
		if (!active) {
			setState({ kind: "idle" });
			return undefined;
		}
		setState({ kind: "browsing", services: [] });
		const onServices = native.addListener("onServices", (event) => {
			const parsed = parseServices(event.services);
			setState(
				parsed.kind === "ok"
					? { kind: "browsing", services: parsed.services }
					: { kind: "failed", message: parsed.message },
			);
		});
		const onState = native.addListener("onState", (event) => {
			if (event.state === "denied") setState({ kind: "denied" });
			else if (event.state === "failed") {
				const message = event.message.length > 0 ? event.message : `error ${event.code}`;
				// NWBrowser waits out a network change; what it found stays listed meanwhile.
				setState((current) =>
					current.kind === "browsing" && current.services.length > 0
						? current
						: { kind: "failed", message },
				);
			} else if (event.state === "browsing") {
				setState((current) =>
					current.kind === "browsing" ? current : { kind: "browsing", services: [] },
				);
			}
		});
		native.start(BONJOUR_TYPE);
		return () => {
			native.stop();
			onServices.remove();
			onState.remove();
		};
	}, [active, native]);
	return state;
}
