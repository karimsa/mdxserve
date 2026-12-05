import { SERVICE_KINDS } from "./model.js";

/**
 * Annotations in a code interface's descriptions (TS10). A line of a description that, trimmed,
 * starts with `@` and a word is an annotation. The ones the explorer reads are taken out of the
 * description before it is parsed as Markdown; any other (`@deprecated`, `@since 2.0`,
 * `@throws X`) stays where it is. `@trait` in the middle of a sentence is no annotation, and
 * neither is a line inside a fenced code block. Pure; format-neutral.
 */

/** What a tag's annotations can say: the service's kind (TS11). */
export const TAG_ANNOTATIONS: ReadonlySet<string> = new Set(SERVICE_KINDS);

/** What an operation's annotations can say: that the method is static (TS13). */
export const OPERATION_ANNOTATIONS: ReadonlySet<string> = new Set(["static"]);

interface Annotated {
	/** The names of the annotations taken out, without the `@`, in the order they were written. */
	annotations: string[];
	/** The description without the lines those annotations were on; anything else as written. */
	text: string;
}

const ANNOTATION = /^@([A-Za-z][\w-]*)(?![\w-])/;
const FENCE = /^(`{3,}|~{3,})/;

/** Take the annotations `read` names out of a description's source text. */
export function takeAnnotations(source: string, read: ReadonlySet<string>): Annotated {
	const annotations: string[] = [];
	const kept: string[] = [];
	/** The fence a code block was opened with, while inside one. */
	let fence: string | null = null;
	// Each line with its own line ending, so the text kept is the text written.
	for (const line of source.split(/(?<=\n)/)) {
		const trimmed = line.trim();
		const fenceMark = FENCE.exec(trimmed)?.[1];
		if (fence !== null) {
			if (fenceMark?.[0] === fence[0] && fenceMark.length >= fence.length) fence = null;
			kept.push(line);
			continue;
		}
		if (fenceMark !== undefined) {
			fence = fenceMark;
			kept.push(line);
			continue;
		}
		const name = ANNOTATION.exec(trimmed)?.[1];
		if (name !== undefined && read.has(name)) annotations.push(name);
		else kept.push(line);
	}
	return { annotations, text: kept.join("") };
}
