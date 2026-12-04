import { useRef, type ReactNode } from "react";
import { ActionSheetIOS, findNodeHandle, type View } from "react-native";
import { Pressable } from "../../primitives/Pressable";

export interface MenuProps<Value extends string> {
	/** What the menu is for, read by assistive technology: "Show as", "Language". */
	label: string;
	/** The trigger's own accessible name, when it says more than `label`: "Language: Go". */
	triggerLabel?: string;
	items: ReadonlyArray<{ value: Value; label: string }>;
	value: Value;
	onSelect(value: Value): void;
	/** The trigger's content. */
	children: ReactNode;
	triggerClassName: string;
	/** Which edge of the trigger the menu lines up with (the web's, Menu.web.tsx). */
	align?: "left" | "right";
	/** Opens above the trigger (the web's, Menu.web.tsx). */
	above?: boolean;
}

/**
 * A button that opens a menu of choices, one of them checked. In the app it is the system's
 * action sheet, as the folder listing's sort is: the choices with ✓ beside the current one, and
 * Cancel. On an iPad the sheet is a popover from the button. The web's is Menu.web.tsx.
 */
export function Menu<Value extends string>({
	label,
	triggerLabel = label,
	items,
	value,
	onSelect,
	children,
	triggerClassName,
}: MenuProps<Value>) {
	const trigger = useRef<View>(null);
	const current = items.find((item) => item.value === value)?.label;
	return (
		<Pressable
			ref={trigger as never}
			accessibilityLabel={triggerLabel}
			// The label says what the menu is for; the value, unless the label already names it.
			accessibilityValue={current && triggerLabel === label ? { text: current } : undefined}
			accessibilityHint="Opens a menu"
			onPress={() =>
				ActionSheetIOS.showActionSheetWithOptions(
					{
						title: label,
						options: [
							...items.map((item) => (item.value === value ? `${item.label} ✓` : item.label)),
							"Cancel",
						],
						cancelButtonIndex: items.length,
						anchor: trigger.current ? (findNodeHandle(trigger.current) ?? undefined) : undefined,
					},
					(index) => {
						const chosen = items[index];
						if (chosen) onSelect(chosen.value);
					},
				)
			}
			className={triggerClassName}
		>
			{children}
		</Pressable>
	);
}
