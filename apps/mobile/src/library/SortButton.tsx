import { LISTING_SORT_OPTIONS, type ListingSortKey } from "@mdxserve/client/listing-sort";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { useActionSheet } from "../action-sheet/action-sheet";

/**
 * The folder listing's sort control, at the end of its title row: a 44 pt button that opens the
 * system's action sheet of the orders (`useActionSheet`), the current one marked. In the content rather than the
 * bar, so it stays beside the folder's name whether or not a folded display moves the bar's
 * items into its vertical bar.
 */
export function SortButton({
	sort,
	onChange,
}: {
	sort: ListingSortKey;
	onChange: (next: ListingSortKey) => void;
}) {
	const showActionSheet = useActionSheet();
	return (
		<Pressable
			accessibilityLabel="Sort"
			accessibilityHint="Chooses the order of the folder's items"
			onPress={() =>
				showActionSheet(
					{
						title: "Sort by",
						options: [
							...LISTING_SORT_OPTIONS.map((option) =>
								option.value === sort ? `${option.label} ✓` : option.label,
							),
							"Cancel",
						],
						cancelButtonIndex: LISTING_SORT_OPTIONS.length,
					},
					(index) => {
						const chosen = LISTING_SORT_OPTIONS[index];
						if (chosen) onChange(chosen.value);
					},
				)
			}
			className="-mr-3 h-11 w-11 shrink-0 items-center justify-center rounded-full"
			testID="folder-sort"
		>
			<Icon name="arrow-up-down" size="md" className="text-text-muted" />
		</Pressable>
	);
}
