import { requireOptionalNativeModule, type EventSubscription } from "expo";

/**
 * What the native module sends (ios/BonjourBrowserModule.swift and
 * android/…/BonjourBrowserModule.kt, the same contract).
 */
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
 * The Bonjour browser, or null where its native code is absent: Expo Go, a build from before
 * the module and the tests. A build of the app has it on iOS and Android.
 */
export const BonjourBrowser: BonjourBrowserNative | null =
	requireOptionalNativeModule<BonjourBrowserNative>("BonjourBrowser");
