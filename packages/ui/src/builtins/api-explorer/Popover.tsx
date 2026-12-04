import type { ReactNode, RefObject } from "react";
import { View } from "react-native";

export type PopoverPlacement = "below-start" | "below-end" | "above-end";

export interface PopoverProps {
	/** The element the popover opens from. */
	anchor: RefObject<unknown>;
	placement: PopoverPlacement;
	/** Set to the popover's own element, so a press inside it is not a press outside. */
	layer: RefObject<unknown>;
	children: ReactNode;
}

const PLACEMENTS: Readonly<Record<PopoverPlacement, string>> = {
	"below-start": "top-full left-0 mt-1",
	"below-end": "top-full right-0 mt-1",
	"above-end": "bottom-full right-0 mb-1",
};

/**
 * A menu or card that opens from a trigger. In the app it is drawn beside the trigger, inside
 * it; the web's (Popover.web.tsx) goes on the page body, above everything.
 */
export function Popover({ placement, layer, children }: PopoverProps) {
	return (
		<View ref={layer as never} className={`absolute z-30 ${PLACEMENTS[placement]}`}>
			{children}
		</View>
	);
}
