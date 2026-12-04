import type { ReactNode } from "react";
import { View } from "react-native";
import { webProps } from "../../primitives/web-props";
import type { CodeScrollerProps } from "./CodeScroller";

/**
 * The lines of Example or Code, which scroll sideways together: an element with
 * `overflow-x: auto`, a region the keyboard can scroll. What stays put is `position: sticky`
 * (CodeLines' classes), so `Pinned` adds nothing on the web.
 */
export function CodeScroller({ label, children }: CodeScrollerProps) {
	return (
		<View
			className="bg-code-bg web:overflow-x-auto"
			{...webProps({ role: "region", "aria-label": label, tabIndex: 0 })}
		>
			{children}
		</View>
	);
}

export function Pinned({ children }: { children: ReactNode; wrap?: boolean }) {
	return children;
}
