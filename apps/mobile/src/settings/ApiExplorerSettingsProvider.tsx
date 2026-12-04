import { createContext, use, useCallback, useMemo, type ReactNode } from "react";
import {
	API_EXPLORER_SETTINGS,
	type ApiExplorerSettings,
} from "@mdxserve/client/api-explorer/settings";
import type { KeyValueStorage } from "../servers/storage";
import { useStoredChoice } from "./stored-choice";

interface ApiExplorerSettingsValue {
	settings: ApiExplorerSettings;
	onSettingsChange(change: Partial<ApiExplorerSettings>): void;
}

const ApiExplorerSettingsContext = createContext<ApiExplorerSettingsValue | null>(null);

/** The API explorer's four client settings on this device, and how to change them. */
export function useApiExplorerSettings(): ApiExplorerSettingsValue {
	const value = use(ApiExplorerSettingsContext);
	if (value === null)
		throw new Error("useApiExplorerSettings needs an ApiExplorerSettingsProvider");
	return value;
}

/** One client setting, kept on the device under the key the web client keeps it under. */
function useSetting<Name extends keyof ApiExplorerSettings>(
	storage: KeyValueStorage,
	name: Name,
	describe: string,
) {
	const definition = API_EXPLORER_SETTINGS[name];
	return useStoredChoice<ApiExplorerSettings[Name]>({
		storage,
		key: definition.key,
		fallback: definition.defaultValue,
		parse: (stored) => {
			try {
				return definition.validate(JSON.parse(stored));
			} catch {
				return undefined;
			}
		},
		format: (value) => JSON.stringify(value),
		describe,
	});
}

/**
 * The API explorer's client settings (design S54, S55): the shape view, the language, Previous /
 * Diff / Current and the compatibility notes, one value each for every shape of every explorer
 * in the app, kept on the device so they survive a restart (see `useStoredChoice` for how saving
 * works). A change reaches every explorer on screen at once.
 */
export function ApiExplorerSettingsProvider({
	storage,
	children,
}: {
	storage: KeyValueStorage;
	children: ReactNode;
}) {
	const shapeView = useSetting(storage, "shapeView", "the shape view");
	const language = useSetting(storage, "language", "the code language");
	const side = useSetting(storage, "side", "the spec side");
	const notes = useSetting(storage, "compatibilityNotes", "the compatibility notes setting");

	const setShapeView = shapeView.set;
	const setLanguage = language.set;
	const setSide = side.set;
	const setNotes = notes.set;
	const onSettingsChange = useCallback(
		(change: Partial<ApiExplorerSettings>) => {
			if (change.shapeView !== undefined) setShapeView(change.shapeView);
			if (change.language !== undefined) setLanguage(change.language);
			if (change.side !== undefined) setSide(change.side);
			if (change.compatibilityNotes !== undefined) setNotes(change.compatibilityNotes);
		},
		[setShapeView, setLanguage, setSide, setNotes],
	);
	const value = useMemo<ApiExplorerSettingsValue>(
		() => ({
			settings: {
				shapeView: shapeView.value,
				language: language.value,
				side: side.value,
				compatibilityNotes: notes.value,
			},
			onSettingsChange,
		}),
		[shapeView.value, language.value, side.value, notes.value, onSettingsChange],
	);
	return <ApiExplorerSettingsContext value={value}>{children}</ApiExplorerSettingsContext>;
}
