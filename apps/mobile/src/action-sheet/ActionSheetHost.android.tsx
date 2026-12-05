import { Host, ListItem, ModalBottomSheet, Text } from "@expo/ui/jetpack-compose";
import { clickable } from "@expo/ui/jetpack-compose/modifiers";
import { useCallback, useState, type ReactNode } from "react";
import { useResolveClassNames } from "uniwind";
import {
	ActionSheetContext,
	ActionSheetShownContext,
	type ActionSheetRequest,
	type ShowActionSheet,
} from "./action-sheet";

type Shown = ActionSheetRequest & { onChoice: (index: number) => void; key: number };

/**
 * Android's list of choices: a Material bottom sheet of the options, in the theme's colours,
 * the title above them. The cancel option is not drawn: a swipe down, a tap outside or the
 * system back gesture cancels, as the sheet's own controls do. A choice that shows another
 * list (a table cell's submenu) replaces this one.
 */
export function ActionSheetHost({ children }: { children: ReactNode }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const surface = useResolveClassNames("bg-surface-raised").backgroundColor;
	const text = useResolveClassNames("text-text-heading").color;
	const muted = useResolveClassNames("text-text-muted").color;
	const show = useCallback<ShowActionSheet>((request, onChoice) => {
		setShown((previous) => ({ ...request, onChoice, key: (previous?.key ?? 0) + 1 }));
	}, []);
	const choose = (index: number) => {
		if (!shown) return;
		setShown(null);
		shown.onChoice(index);
	};
	return (
		<ActionSheetContext value={show}>
			<ActionSheetShownContext value={shown !== null}>{children}</ActionSheetShownContext>
			{shown ? (
				<Host matchContents={true} key={shown.key}>
					<ModalBottomSheet
						onDismissRequest={() => choose(shown.cancelButtonIndex)}
						containerColor={surface}
						contentColor={text}
					>
						{shown.title ? (
							<ListItem colors={{ containerColor: surface, contentColor: muted }}>
								<ListItem.HeadlineContent>
									<Text color={muted}>{shown.title}</Text>
								</ListItem.HeadlineContent>
							</ListItem>
						) : null}
						{shown.options.map((option, index) =>
							index === shown.cancelButtonIndex ? null : (
								<ListItem
									key={index}
									colors={{ containerColor: surface, contentColor: text }}
									modifiers={[clickable(() => choose(index))]}
								>
									<ListItem.HeadlineContent>
										<Text color={text}>{option}</Text>
									</ListItem.HeadlineContent>
								</ListItem>
							),
						)}
					</ModalBottomSheet>
				</Host>
			) : null}
		</ActionSheetContext>
	);
}
