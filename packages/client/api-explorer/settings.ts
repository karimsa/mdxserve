/**
 * The API explorer's four client settings (design S54, S55): one value each for every shape of
 * every explorer on a client, kept by the web client in `localStorage` and by the app in its
 * device storage, under the same keys.
 */

export type ShapeView = "schema" | "example" | "code";
export type CodeLanguage = "typescript" | "python" | "go" | "rust" | "java";
/** Which spec a shape shows: the before spec, the differences, or the spec. */
export type SpecSide = "previous" | "diff" | "current";

export interface ApiExplorerSettings {
	shapeView: ShapeView;
	language: CodeLanguage;
	side: SpecSide;
	compatibilityNotes: boolean;
}

/** The choices of the shape's cog menu, in order, with their labels. */
export const SHAPE_VIEWS: ReadonlyArray<{ value: ShapeView; label: string }> = [
	{ value: "schema", label: "Schema" },
	{ value: "example", label: "Example" },
	{ value: "code", label: "Code" },
];

/** The languages of the Code view's menu, in order, with their labels. */
export const CODE_LANGUAGES: ReadonlyArray<{ value: CodeLanguage; label: string }> = [
	{ value: "typescript", label: "TypeScript" },
	{ value: "python", label: "Python" },
	{ value: "go", label: "Go" },
	{ value: "rust", label: "Rust" },
	{ value: "java", label: "Java" },
];

/** Previous / Diff / Current, in that order (S41). */
export const SPEC_SIDES: ReadonlyArray<{ value: SpecSide; label: string }> = [
	{ value: "previous", label: "Previous" },
	{ value: "diff", label: "Diff" },
	{ value: "current", label: "Current" },
];

/**
 * Code, TypeScript, Diff, and compatibility notes on (S55).
 * @internal Exported for its tests.
 */
export const DEFAULT_API_EXPLORER_SETTINGS: ApiExplorerSettings = {
	shapeView: "code",
	language: "typescript",
	side: "diff",
	compatibilityNotes: true,
};

interface SettingDefinition<Value> {
	/** Where both clients keep it. Its stored text is the value as JSON. */
	key: string;
	defaultValue: Value;
	/** The value, or undefined when it is not one of the setting's choices. */
	validate(value: unknown): Value | undefined;
}

function oneOf<Value extends string>(
	choices: ReadonlyArray<{ value: Value }>,
): (value: unknown) => Value | undefined {
	return (value) => choices.find((choice) => choice.value === value)?.value;
}

/** Each setting's storage key, default and validator. */
export const API_EXPLORER_SETTINGS: {
	[Name in keyof ApiExplorerSettings]: SettingDefinition<ApiExplorerSettings[Name]>;
} = {
	shapeView: {
		key: "mdxserve.api-explorer.shape-view",
		defaultValue: DEFAULT_API_EXPLORER_SETTINGS.shapeView,
		validate: oneOf(SHAPE_VIEWS),
	},
	language: {
		key: "mdxserve.api-explorer.language",
		defaultValue: DEFAULT_API_EXPLORER_SETTINGS.language,
		validate: oneOf(CODE_LANGUAGES),
	},
	side: {
		key: "mdxserve.api-explorer.side",
		defaultValue: DEFAULT_API_EXPLORER_SETTINGS.side,
		validate: oneOf(SPEC_SIDES),
	},
	compatibilityNotes: {
		key: "mdxserve.api-explorer.compatibility-notes",
		defaultValue: DEFAULT_API_EXPLORER_SETTINGS.compatibilityNotes,
		validate: (value) => (typeof value === "boolean" ? value : undefined),
	},
};

/** A setting's stored text as its value: its default when absent, not JSON or not a choice. */
export function parseSetting<Name extends keyof ApiExplorerSettings>(
	name: Name,
	stored: string | null,
): ApiExplorerSettings[Name] {
	const definition = API_EXPLORER_SETTINGS[name];
	if (stored === null) return definition.defaultValue;
	try {
		return definition.validate(JSON.parse(stored)) ?? definition.defaultValue;
	} catch {
		return definition.defaultValue;
	}
}
