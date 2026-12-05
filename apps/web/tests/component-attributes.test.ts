import { describe, expect, it } from "vitest";
import { readAttributes, writeAttributes } from "../src/editor/component-attributes";

const NAMES = ["id", "spec", "before"] as const;

describe("readAttributes", () => {
	it("reads text, {null} and absent attributes apart", () => {
		expect(
			readAttributes(
				'<ApiExplorer id="api" interfaceType="http" spec={"./a.yaml"} before={null} />',
				"ApiExplorer",
				NAMES,
			),
		).toEqual({ id: "api", spec: "./a.yaml", before: null });
		expect(
			readAttributes(
				'<ApiExplorer id="api" interfaceType="http" spec="./a.yaml" />',
				"ApiExplorer",
				NAMES,
			),
		).toEqual({
			id: "api",
			spec: "./a.yaml",
			before: undefined,
		});
	});

	it("gives null for what a form cannot show", () => {
		expect(
			readAttributes(
				'<ApiExplorer id="api" interfaceType="http" spec={path} />',
				"ApiExplorer",
				NAMES,
			),
		).toBeNull();
		expect(readAttributes("<ApiExplorer {...props} />", "ApiExplorer", NAMES)).toBeNull();
		expect(readAttributes('<Chart id="api" />', "ApiExplorer", NAMES)).toBeNull();
		expect(readAttributes("Some prose", "ApiExplorer", NAMES)).toBeNull();
		expect(readAttributes("<ApiExplorer id=", "ApiExplorer", NAMES)).toBeNull();
	});
});

describe("writeAttributes", () => {
	const source =
		'<ApiExplorer\n  id="api"\n  interfaceType="http"\n  spec="./a.yaml"\n  format="openapi"\n/>';

	it("changes one attribute and leaves every other byte", () => {
		expect(writeAttributes(source, "ApiExplorer", { spec: "./b.yaml" })).toBe(
			'<ApiExplorer\n  id="api"\n  interfaceType="http"\n  spec="./b.yaml"\n  format="openapi"\n/>',
		);
	});

	it("adds an attribute after the last one, {null} included", () => {
		expect(writeAttributes(source, "ApiExplorer", { before: null })).toBe(
			'<ApiExplorer\n  id="api"\n  interfaceType="http"\n  spec="./a.yaml"\n  format="openapi" before={null}\n/>',
		);
		expect(writeAttributes("<ApiExplorer />", "ApiExplorer", { id: "api" })).toBe(
			'<ApiExplorer id="api" />',
		);
	});

	it("removes an attribute with the space before it", () => {
		expect(
			writeAttributes(
				'<ApiExplorer id="api" interfaceType="http" before="./old.yaml" spec="./a.yaml" />',
				"ApiExplorer",
				{
					before: undefined,
				},
			),
		).toBe('<ApiExplorer id="api" interfaceType="http" spec="./a.yaml" />');
		expect(writeAttributes(source, "ApiExplorer", { before: undefined })).toBe(source);
	});

	it("changes the last attribute and adds another in one go", () => {
		expect(
			writeAttributes(
				'<ApiExplorer id="api" interfaceType="http" spec="./a.yaml" />',
				"ApiExplorer",
				{
					spec: "./b.yaml",
					before: "./a.yaml@main",
				},
			),
		).toBe('<ApiExplorer id="api" interfaceType="http" spec="./b.yaml" before="./a.yaml@main" />');
	});

	it("writes a value a quoted attribute cannot hold as an expression, and reads it back", () => {
		const written = writeAttributes(source, "ApiExplorer", { spec: './odd "name".yaml' })!;
		expect(written).toContain('spec={"./odd \\"name\\".yaml"}');
		expect(readAttributes(written, "ApiExplorer", NAMES)?.spec).toBe('./odd "name".yaml');
	});

	it("gives null for a source that is not the element", () => {
		expect(writeAttributes("Some prose", "ApiExplorer", { spec: "./b.yaml" })).toBeNull();
	});
});
