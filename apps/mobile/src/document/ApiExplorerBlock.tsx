import { createContext, use } from "react";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import type { ApiExplorerProps } from "@mdxserve/shared/builtins/api-explorer";
import type { SpecUnavailableReason } from "@mdxserve/client/api-explorer/model";
import SharedApiExplorer, { ApiExplorerMessage } from "@mdxserve/ui/builtins/ApiExplorer";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import { CommentHighlightsContext } from "@mdxserve/ui/document/comment-highlights";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import { useServerQueryOptions } from "../servers/server-query";
import type { SavedServer } from "../servers/store";
import { useApiExplorerSettings } from "../settings/ApiExplorerSettingsProvider";
import { TaskTogglesProvider } from "./task-toggles";

/** What an API explorer needs from the document screen around it. */
export interface ApiExplorerHost {
	/** The server the document is read from, which the block asks for its spec. */
	server: SavedServer;
	/** Scrolls the document so an operation's row (its element) is at the top, below the bar. */
	reveal(row: unknown): void;
}

export const ApiExplorerHostContext = createContext<ApiExplorerHost | null>(null);

/** The `getApiExplorer` query key of every block in one document, for its live update. */
export function isApiExplorerQueryOf(serverId: string, path: string) {
	return (queryKey: readonly unknown[]) =>
		queryKey[0] === serverId &&
		queryKey[1] === "getApiExplorer" &&
		(queryKey[2] as { path?: string } | undefined)?.path === path;
}

/** What the block says when its spec cannot be shown, by the server's reason (as the web's). */
const UNAVAILABLE: Readonly<Record<SpecUnavailableReason, string>> = {
	missing: "The spec file was not found",
	"outside-root": "The spec file is outside this folder",
	"too-large": "The spec file is too large to show",
	unparseable: "The spec file could not be read",
	"unsupported-format": "The spec's format is not supported",
	"invalid-prop": "This API explorer has no valid interface type",
};

/**
 * An `<ApiExplorer>` block in the app: the shared explorer (@mdxserve/ui) with the app's data.
 * `getApiExplorer` for this block is fetched when the block is shown and again whenever the
 * document changes on disk (the document screen's live update), and the client settings are the
 * device's (`ApiExplorerSettingsProvider`). Nothing inside it is selectable text, a table cell
 * with a menu, a comment highlight or a task box of the document (S58): a description is the
 * spec's, not the document's, so it starts no thread and ticks nothing.
 */
export function ApiExplorerBlock({ id }: ApiExplorerProps) {
	const host = use(ApiExplorerHostContext);
	const path = use(DocContext)?.path ?? "";
	return (
		<View className="my-3">
			{host && path ? (
				<SelectableBlockContext value={null}>
					<CellMenuContext value={null}>
						<CommentHighlightsContext value={null}>
							<TaskTogglesProvider value={null}>
								<LoadedExplorer host={host} path={path} id={id} />
							</TaskTogglesProvider>
						</CommentHighlightsContext>
					</CellMenuContext>
				</SelectableBlockContext>
			) : (
				<ApiExplorerMessage
					tone="danger"
					title="The API explorer could not load"
					message="It is shown only in a document read from a server."
				/>
			)}
		</View>
	);
}

/** The block's explorer, or what it says while it loads or when it cannot be shown. */
function LoadedExplorer({ host, path, id }: { host: ApiExplorerHost; path: string; id: string }) {
	const serverQuery = useServerQueryOptions();
	const { settings, onSettingsChange } = useApiExplorerSettings();
	const query = useQuery({
		...serverQuery(host.server, "getApiExplorer", { path, id }, (client, input) =>
			client.getApiExplorer.query(input),
		),
		// A change on disk arrives over the live update socket, which refetches it.
		staleTime: Infinity,
	});

	if (query.data?.kind === "ok")
		return (
			<SharedApiExplorer
				id={id}
				data={query.data}
				settings={settings}
				onSettingsChange={onSettingsChange}
				reveal={host.reveal}
			/>
		);
	if (query.data?.kind === "spec-unavailable")
		return (
			<ApiExplorerMessage
				tone="danger"
				title={UNAVAILABLE[query.data.reason]}
				message={query.data.message}
			/>
		);
	if (query.data?.kind === "no-block")
		return (
			<ApiExplorerMessage
				tone="danger"
				title="This API explorer was not found"
				message="The document changed before the explorer loaded. Pull down to read it again."
			/>
		);
	if (query.isError)
		return (
			<ApiExplorerMessage
				tone="danger"
				title="The API explorer could not load"
				message={query.error.message}
			/>
		);
	return <ApiExplorerMessage title="Loading the API…" message="Reading the spec." />;
}
