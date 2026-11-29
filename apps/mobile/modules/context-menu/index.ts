import { requireNativeView, requireOptionalNativeModule } from "expo";
import { createElement, useMemo, type ComponentType } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";

/** One item of the menu, as the native view shows it (ios/ContextMenuModule.swift `MenuItem`). */
export interface MenuItemSpec {
	/** What `onAction` reports when the item is chosen. */
	id: string;
	title: string;
	/** A second line under the title: what the item copies or opens. */
	subtitle?: string;
	/** An SF Symbol's name. */
	icon?: string;
	/** Shown with a checkmark. */
	checked?: boolean;
	/**
	 * A submenu, which the system opens from this item (format 2 only: never sent to a build
	 * that reads format 1). The item itself then sends no `onAction`.
	 */
	children?: readonly MenuItemSpec[];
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

/**
 * The versions of the `items` JSON this file can write: 1, a flat list (the development build
 * 617a8ba2 and others before submenus), and 2, which adds `children`. The module says which it
 * reads (`menuFormat`); a format 2 module also reads a flat list.
 */
const MENU_FORMATS = [1, 2] as const;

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
 * The `items` format the installed module reads (1: flat only; 2: submenus too), or null where
 * there is no module this file can write to.
 */
export const contextMenuFormat: 1 | 2 | null =
	MENU_FORMATS.find((format) => format === nativeModule?.menuFormat) ?? null;

/**
 * The view that gives its children the system context menu (`UIContextMenuInteraction`: the
 * lift, the haptic, the menu), or null where its native code is absent or reads another format:
 * Expo Go, Android, the tests, and a development build made before it. The module is looked up
 * before the view, so an app without it never asks React Native for a view it has not got.
 */
export const ContextMenuView: ComponentType<ContextMenuProps> | null =
	contextMenuFormat === null ? null : nativeView();
