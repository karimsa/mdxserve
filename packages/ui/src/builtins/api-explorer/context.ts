import { createContext, useContext, type ReactNode } from "react";
import type { ApiModel, Difference } from "@mdxserve/client/api-explorer/model";
import type { ApiExplorerSettings } from "@mdxserve/client/api-explorer/settings";
import { wording, type Wording } from "@mdxserve/client/api-explorer/wording";
import type { TypeLinks } from "./parts";

/** What every part of one explorer reads: the two specs, their differences and the settings. */
export interface ExplorerData {
	spec: ApiModel;
	before: ApiModel | null;
	differences: readonly Difference[];
	settings: ApiExplorerSettings;
	onSettingsChange(change: Partial<ApiExplorerSettings>): void;
	/** Where an open menu or card is mounted (the web's page body); see `ApiExplorerViewProps`. */
	portal: ((popover: ReactNode) => ReactNode) | undefined;
	/**
	 * Keeps each operation row's element (by its key) and each type row's (by `type:<name>`), which
	 * a link reveals: from Release notes, the chart, a type's "Used by" or a type name.
	 */
	registerRow(operation: string, element: unknown): void;
	/**
	 * The response row the reader last opened in each operation, by operation key: null when they
	 * closed it, absent before any pick (TS24). Kept while the document is open, never saved, so
	 * it outlives the operation being closed and opened again.
	 */
	openResponses: ReadonlyMap<string, string | null>;
	onOpenResponse(operation: string, status: string | null): void;
	/** Every row of the Types section, whose names are links in a shape's Schema and Code views (TS28). */
	typeLinks: TypeLinks;
}

export const ExplorerContext = createContext<ExplorerData | null>(null);

/**
 * The words the explorer says who a difference breaks with (TS35): "clients" and "server", or a
 * code interface's "callers" and "implementation". Outside an explorer, an HTTP API's.
 */
export function useWording(): Wording {
	return wording(useContext(ExplorerContext)?.spec.interfaceType ?? "http");
}

export function useExplorer(): ExplorerData {
	const data = useContext(ExplorerContext);
	if (!data) throw new Error("An API explorer part rendered outside its explorer");
	return data;
}
