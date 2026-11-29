import { requireNativeView, requireOptionalNativeModule } from "expo";
import { createElement, useMemo, type ComponentType } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";

/** One item of the menu, as the native view shows it (ios/ContextMenuModule.swift `MenuItem`). */
interface MenuItemSpec {
	/** What `onAction` reports when the item is chosen. */
	id: string;
	title: string;
	/** A second line under the title: what the item copies or opens. */
	subtitle?: string;
	/** An SF Symbol's name. */
	icon?: string;
	/** Shown with a checkmark. */
	checked?: boolean;
}

export interface ContextMenuProps extends ViewProps {
	/** The menu's items; none gives no menu. */
	items: readonly MenuItemSpec[];
	/** The lifted view's background, as `processColor` gives it. */
	previewColor?: number;
	/** The lifted view's corner radius, in points. */
	cornerRadius?: number;
	/** The reader chose an item. */
	onAction?: (event: NativeSyntheticEvent<{ id: string }>) => void;
	/** The view could not read `items` and shows no menu. */
	onItemsError?: (event: NativeSyntheticEvent<{ message: string }>) => void;
}

/** The version of the `items` JSON this file writes; the module says which it reads (`menuFormat`). */
const MENU_FORMAT = 1;

type NativeProps = Omit<ContextMenuProps, "items"> & { items: string };

function nativeView(): ComponentType<ContextMenuProps> {
	const Native = requireNativeView<NativeProps>("ContextMenu");
	return function ContextMenu({ items, ...props }: ContextMenuProps) {
		// Encoded once per change of the items, not on every render.
		const encoded = useMemo(() => JSON.stringify(items), [items]);
		return createElement(Native, { ...props, items: encoded });
	};
}

const nativeModule =
	Platform.OS === "ios"
		? requireOptionalNativeModule<{ menuFormat?: unknown }>("ContextMenu")
		: null;

/**
 * The view that gives its children the system context menu (`UIContextMenuInteraction`: the
 * lift, the haptic, the menu), or null where its native code is absent or reads another format:
 * Expo Go, Android, the tests, and a development build made before it. The module is looked up
 * before the view, so an app without it never asks React Native for a view it has not got.
 */
export const ContextMenuView: ComponentType<ContextMenuProps> | null =
	nativeModule?.menuFormat === MENU_FORMAT ? nativeView() : null;
