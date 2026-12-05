import { useCallback, useContext, useMemo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useAtom } from "jotai";
import SharedApiExplorer, { ApiExplorerMessage } from "@mdxserve/ui/builtins/ApiExplorer";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import type { ApiExplorerProps } from "@mdxserve/shared/builtins/api-explorer";
import type { SpecUnavailableReason } from "@mdxserve/client/api-explorer/model";
import type { ApiExplorerSettings } from "@mdxserve/client/api-explorer/settings";
import { trpc } from "../api";
import { BlockSettingsContext } from "./block-settings";
import {
	apiExplorerLanguageAtom,
	apiExplorerNotesAtom,
	apiExplorerShapeViewAtom,
	apiExplorerSideAtom,
} from "../state";

/** What the block says when its spec cannot be shown, by the server's reason. */
const UNAVAILABLE: Readonly<Record<SpecUnavailableReason, string>> = {
	missing: "The spec file was not found",
	"outside-root": "The spec file is outside this folder",
	"too-large": "The spec file is too large to show",
	unparseable: "The spec file could not be read",
	"unsupported-format": "The spec's format is not supported",
	"invalid-prop": "This API explorer has no valid interface type",
};

/** An open menu or card goes on the page body, so nothing in the explorer draws over it or clips it. */
function toPageBody(popover: ReactNode): ReactNode {
	return typeof document === "undefined" ? null : createPortal(popover, document.body);
}

/** The four client settings, from this browser's storage (apps/web/src/state.ts). */
function useApiExplorerSettings() {
	const [shapeView, setShapeView] = useAtom(apiExplorerShapeViewAtom);
	const [language, setLanguage] = useAtom(apiExplorerLanguageAtom);
	const [side, setSide] = useAtom(apiExplorerSideAtom);
	const [compatibilityNotes, setCompatibilityNotes] = useAtom(apiExplorerNotesAtom);
	const settings = useMemo<ApiExplorerSettings>(
		() => ({ shapeView, language, side, compatibilityNotes }),
		[shapeView, language, side, compatibilityNotes],
	);
	const onSettingsChange = useCallback(
		(change: Partial<ApiExplorerSettings>) => {
			if (change.shapeView !== undefined) setShapeView(change.shapeView);
			if (change.language !== undefined) setLanguage(change.language);
			if (change.side !== undefined) setSide(change.side);
			if (change.compatibilityNotes !== undefined) setCompatibilityNotes(change.compatibilityNotes);
		},
		[setShapeView, setLanguage, setSide, setCompatibilityNotes],
	);
	return { settings, onSettingsChange };
}

/**
 * The shared `ApiExplorer` (@mdxserve/ui) with the web client's data: `getApiExplorer` for this
 * block, fetched when the block is shown and again whenever its document changes on disk
 * (`invalidateDocument`), the client settings kept in this browser, and the button that opens
 * the block's own settings where the reader may edit.
 */
export default function ApiExplorer({ id }: ApiExplorerProps) {
	const path = useContext(DocContext)?.path ?? "";
	const { settings, onSettingsChange } = useApiExplorerSettings();
	const onOpenSettings = useContext(BlockSettingsContext);
	const query = useQuery(
		trpc.getApiExplorer.queryOptions({ path, id }, { enabled: path !== "", staleTime: Infinity }),
	);

	if (query.data?.kind === "ok")
		return (
			<SharedApiExplorer
				id={id}
				data={query.data}
				settings={settings}
				onSettingsChange={onSettingsChange}
				portal={toPageBody}
				onOpenSettings={onOpenSettings}
			/>
		);
	if (query.data?.kind === "spec-unavailable")
		return (
			<ApiExplorerMessage
				tone="danger"
				title={UNAVAILABLE[query.data.reason]}
				message={query.data.message}
				onOpenSettings={onOpenSettings}
			/>
		);
	if (query.data?.kind === "no-block")
		return (
			<ApiExplorerMessage
				tone="danger"
				title="This API explorer was not found"
				message="The document changed before the explorer loaded. Reload the page to show it."
			/>
		);
	if (query.isError)
		return (
			<ApiExplorerMessage
				tone="danger"
				title="The API explorer could not load"
				message={query.error.message}
				onOpenSettings={onOpenSettings}
			/>
		);
	return <ApiExplorerMessage title="Loading the API…" message="Reading the spec." />;
}
