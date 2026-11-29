import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import { Platform, type ViewProps } from "react-native";

export interface SheetVerticalBarProps extends ViewProps {
	/**
	 * The presented sheet's `preferredVerticalBarBehavior` (iOS 27.1): `"disabled"` moves the
	 * status bar out of a folded display's vertical bar while the sheet is up; `"automatic"`
	 * leaves it to iOS. No other view controller's answer changes.
	 */
	behavior: "automatic" | "disabled";
}

/**
 * The version of the props this file sends. The module says which it reads (`propsFormat` in
 * ios/SheetVerticalBarModule.swift); a build that reads another is treated as absent.
 */
const PROPS_FORMAT = 1;

const nativeModule =
	Platform.OS === "ios"
		? requireOptionalNativeModule<{ propsFormat?: unknown }>("SheetVerticalBar")
		: null;

/**
 * An empty view to render inside a presented sheet, which sets that sheet's vertical bar
 * behaviour, or null where its native code is absent or reads another format: Expo Go, Android,
 * the tests, and a development build made before it. The module is looked up before the view,
 * so an app without it never asks React Native for a view it has not got.
 */
export const SheetVerticalBarView: ComponentType<SheetVerticalBarProps> | null =
	nativeModule?.propsFormat === PROPS_FORMAT
		? requireNativeView<SheetVerticalBarProps>("SheetVerticalBar")
		: null;
