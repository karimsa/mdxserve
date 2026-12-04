import { z } from "zod";
import { statefulIdProp } from "./id";

export const apiExplorerProps = z.object({
	id: statefulIdProp,
	spec: z
		.string()
		.describe(
			"Path of the spec file (OpenAPI 3.0 or 3.1, JSON or YAML), relative to the document like a Markdown image.",
		),
	before: z
		.string()
		.nullable()
		.optional()
		.describe(
			"The before spec to compare with: a file path, a file path followed by `@` and a git commit or ref (`./openapi.yaml@main`), or `{null}` for none. Omitted, the spec as last committed (`@HEAD`) when it is tracked in git.",
		),
	format: z
		.enum(["openapi"])
		.optional()
		.describe("The spec's format; omitted, it is detected from the file's content."),
});

export type ApiExplorerProps = z.infer<typeof apiExplorerProps>;
