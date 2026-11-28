import { requireOptionalNativeModule, type EventSubscription } from "expo";
import { Platform } from "react-native";

/** What the native module sends (ios/BonjourBrowserModule.swift). */
interface BonjourBrowserEvents {
	/** The whole current list, as JSON: `[{ name, txt }]`. */
	onServices(event: { services: string }): void;
	onState(event: { state: string; message: string; code: number }): void;
}

export interface BonjourBrowserNative {
	start(type: string): void;
	stop(): void;
	addListener<Name extends keyof BonjourBrowserEvents>(
		name: Name,
		listener: BonjourBrowserEvents[Name],
	): EventSubscription;
}

/**
 * The Bonjour browser, or null where its native code is absent: Expo Go, Android and the tests.
 * Only the development build has it.
 */
export const BonjourBrowser: BonjourBrowserNative | null =
	Platform.OS === "ios"
		? requireOptionalNativeModule<BonjourBrowserNative>("BonjourBrowser")
		: null;
