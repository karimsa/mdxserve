import { createContext, use } from "react";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import type { ApiExplorerProps } from "@mdxserve/shared/builtins/api-explorer";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useServerQueryOptions } from "../servers/server-query";
import type { SavedServer } from "../servers/store";

/** The server the document screen reads from, which an API explorer card asks for its title. */
export const ApiExplorerServerContext = createContext<SavedServer | null>(null);

/**
 * An `<ApiExplorer>` block in the app, until the app draws the explorer itself (S57): a card
 * with the spec's title that sends the reader to a browser. The title comes from
 * `getApiExplorer`; until it arrives, or when the spec cannot be read, the card says "API".
 */
export function ApiExplorerCard({ id }: ApiExplorerProps) {
	const server = use(ApiExplorerServerContext);
	const path = use(DocContext)?.path ?? "";
	return server && path ? (
		<SpecTitleCard server={server} path={path} id={id} />
	) : (
		<Card title="API" />
	);
}

/** The card, once there is a server to ask for the spec's title. */
function SpecTitleCard({ server, path, id }: { server: SavedServer; path: string; id: string }) {
	const serverQuery = useServerQueryOptions();
	const query = useQuery({
		...serverQuery(server, "getApiExplorer", { path, id }, (client, input) =>
			client.getApiExplorer.query(input),
		),
		staleTime: Infinity,
	});
	return <Card title={query.data?.kind === "ok" ? query.data.spec.title : "API"} />;
}

function Card({ title }: { title: string }) {
	return (
		<View className="my-2 flex-row items-center gap-3 rounded-[10px] border border-border-default bg-surface-card px-4 py-3.5">
			<Icon name="code" size="sm" className="text-text-subtle" />
			<View className="min-w-0 flex-1 gap-0.5">
				<Text tone="heading" weight="bold">
					{title}
				</Text>
				<Text tone="muted" size="sm">
					Open this document in a browser to explore the API
				</Text>
			</View>
		</View>
	);
}
