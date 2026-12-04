import { createContext, useContext, type ReactNode } from "react";
import type { ApiModel, Difference } from "@mdxserve/client/api-explorer/model";
import type { ApiExplorerSettings } from "@mdxserve/client/api-explorer/settings";

/** What every part of one explorer reads: the two specs, their differences and the settings. */
export interface ExplorerData {
	spec: ApiModel;
	before: ApiModel | null;
	differences: readonly Difference[];
	settings: ApiExplorerSettings;
	onSettingsChange(change: Partial<ApiExplorerSettings>): void;
	/** Where an open menu or card is mounted (the web's page body); see `ApiExplorerViewProps`. */
	portal: ((popover: ReactNode) => ReactNode) | undefined;
	/** Keeps each operation row's element, which a link from Release notes or the chart reveals. */
	registerRow(operation: string, element: unknown): void;
}

export const ExplorerContext = createContext<ExplorerData | null>(null);

export function useExplorer(): ExplorerData {
	const data = useContext(ExplorerContext);
	if (!data) throw new Error("An API explorer part rendered outside its explorer");
	return data;
}
