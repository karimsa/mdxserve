import type { ComponentProps } from "react";
import type { Role } from "react-native";
import { Pressable as NativePressable } from "react-native";

export interface PressableProps extends Omit<ComponentProps<typeof NativePressable>, "role"> {
	/** What the control is to assistive technology; a `<button>` on the web by default. */
	role?: "button" | "link" | "tab" | "checkbox" | "menuitem" | "menuitemradio" | "switch";
	className?: string;
}

/**
 * Something to press. On the web it is a real `<button>` (react-native-web maps the role), so
 * it takes focus, answers Enter and Space, and gets the global focus ring.
 */
export function Pressable({ role = "button", className = "", ...props }: PressableProps) {
	// `menuitemradio` is ARIA's own; React Native's `Role` has no name for it, and passes it on.
	return (
		<NativePressable {...props} role={role as Role} className={`cursor-pointer ${className}`} />
	);
}
