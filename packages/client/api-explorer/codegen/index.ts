import type { Item } from "../lines";
import type { ApiModel, DifferenceAt, Shape } from "../model";
import type { CodeLanguage } from "../settings";
import { collectDeclarations } from "./declarations";
import type { Dialect } from "./dialect";
import { go } from "./go";
import { java } from "./java";
import { python } from "./python";
import { rust } from "./rust";
import { typescript } from "./typescript";

const DIALECTS: Readonly<Record<CodeLanguage, Dialect>> = { typescript, python, go, rust, java };

/** How `language` writes a type, as the Code view's declarations do. */
export function typeWriter(language: CodeLanguage): Dialect["type"] {
	return DIALECTS[language].type;
}

/**
 * The Code view's items for a shape in one language: one group per declaration, keyed by its
 * place (`Declaration.key`), holding one item per field, keyed by the field's name.
 */
export function codeItems(
	shape: Shape,
	shapes: ApiModel["shapes"],
	at: DifferenceAt,
	language: CodeLanguage,
): Item[] {
	const dialect = DIALECTS[language];
	const items = collectDeclarations(shape, shapes, at).map((declaration): Item => {
		if (declaration.kind === "alias")
			return {
				kind: "line",
				key: declaration.key,
				lines: [dialect.alias(declaration.name, dialect.type(declaration.type))],
				targets: declaration.targets,
			};
		const children: Item[] = declaration.fields.map((field) => ({
			kind: "line",
			key: field.field.name,
			lines: dialect.field(field),
			targets: field.targets,
		}));
		if (children.length === 0 && dialect.empty.length > 0)
			children.push({ kind: "line", key: "", lines: dialect.empty, targets: [] });
		return {
			kind: "group",
			key: declaration.key,
			open: dialect.open(declaration),
			children,
			close: dialect.close,
			separator: dialect.separator,
			targets: declaration.targets,
		};
	});
	return dialect.usesFirst ? items.reverse() : items;
}
