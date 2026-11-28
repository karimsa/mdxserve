import { Link, type Href } from "expo-router";
import { View } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";

/** One entry of `getFolderListing`. */
interface FolderEntry {
	name: string;
	isDir: boolean;
	isDoc: boolean;
	title?: string;
}

/** What a row calls its entry: a document's title when it has one, else the file's name. */
export function entryLabel(entry: FolderEntry): string {
	return entry.isDoc && entry.title ? entry.title : entry.name;
}

/** The VoiceOver custom action that moves a document to the Trash. */
const TRASH_ACTION = { name: "trash", label: "Move to Trash" };

/**
 * A folder or a document opens; any other file in the folder is listed but not opened, since
 * the app reads only documents. With `onTrash`, a document's row offers "Move to Trash" in its
 * long-press context menu (the system's, through expo-router's `Link.Menu`) and as a VoiceOver
 * custom action. `trashing` dims the row while its trash is on its way and disables both.
 */
export function FolderEntryRow({
	entry,
	href,
	onTrash,
	trashing = false,
}: {
	entry: FolderEntry;
	href: Href;
	onTrash?: () => void;
	trashing?: boolean;
}) {
	const label = entryLabel(entry);
	const icon = entry.isDir ? "folder" : entry.isDoc ? "file-text" : "file";
	const content = (
		<>
			<Icon
				name={icon}
				size="md"
				className={entry.isDir ? "text-text-accent" : "text-text-subtle"}
			/>
			<View className="flex-1">
				<Text weight={entry.isDir || entry.isDoc ? "semibold" : "regular"}>{label}</Text>
				{label === entry.name ? null : (
					<Text size="sm" tone="muted">
						{entry.name}
					</Text>
				)}
			</View>
		</>
	);
	if (!entry.isDir && !entry.isDoc) {
		return (
			<View
				accessibilityLabel={label}
				className="flex-row items-center gap-3 border-b border-border-subtle py-3"
			>
				{content}
			</View>
		);
	}
	// Only documents: the server trashes files, never folders.
	const trash = entry.isDoc ? onTrash : undefined;
	return (
		<Link href={href} push={true} asChild={true}>
			<Link.Trigger>
				<Pressable
					accessibilityLabel={entry.isDir ? `Folder ${label}` : `Document ${label}`}
					accessibilityActions={trash && !trashing ? [TRASH_ACTION] : undefined}
					onAccessibilityAction={(event) => {
						if (event.nativeEvent.actionName === TRASH_ACTION.name && !trashing) trash?.();
					}}
					accessibilityState={{ busy: trashing }}
					className={`flex-row items-center gap-3 border-b border-border-subtle py-3${trashing ? " opacity-50" : ""}`}
				>
					{content}
					<Icon name="chevron-right" size="sm" className="text-text-subtle" />
				</Pressable>
			</Link.Trigger>
			{/* Kept while the trash is on its way, disabled, so the row's native view stays the same. */}
			{trash ? (
				<Link.Menu>
					<Link.MenuAction icon="trash" destructive={true} disabled={trashing} onPress={trash}>
						{TRASH_ACTION.label}
					</Link.MenuAction>
				</Link.Menu>
			) : null}
		</Link>
	);
}
