import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
	OPERATION_ANNOTATIONS,
	TAG_ANNOTATIONS,
	takeAnnotations,
} from "../../src/api-specs/annotations.js";

/** The guarantees of `takeAnnotations` (TS10) over descriptions drawn from a small vocabulary. */

const READ = new Set([...TAG_ANNOTATIONS, ...OPERATION_ANNOTATIONS]);
const lineArb = fc.oneof(
	fc.constantFrom(
		"@static",
		"  @class",
		"@trait ",
		"@deprecated",
		"@since 2.0",
		"@throws Error",
		"A @trait mid-sentence.",
		"```",
		"~~~",
		"",
		"Plain text.",
	),
	fc.string({ maxLength: 12 }),
);
const sourceArb = fc
	.tuple(fc.array(lineArb, { maxLength: 12 }), fc.constantFrom("\n", "\r\n"))
	.map(([lines, ending]) => lines.join(ending));

describe("takeAnnotations' guarantees", () => {
	it("returns a text with no annotation it reads unchanged", () => {
		fc.assert(
			fc.property(sourceArb, (source) => {
				const taken = takeAnnotations(source, READ);
				if (taken.annotations.length === 0) expect(taken.text).toBe(source);
			}),
		);
		fc.assert(
			fc.property(fc.string(), (source) => {
				const noAnnotation = source.replace(/@/g, "");
				expect(takeAnnotations(noAnnotation, READ)).toEqual({
					annotations: [],
					text: noAnnotation,
				});
			}),
		);
	});

	it("takes nothing more out of a text it already took annotations out of", () => {
		fc.assert(
			fc.property(sourceArb, (source) => {
				const once = takeAnnotations(source, READ);
				expect(takeAnnotations(once.text, READ)).toEqual({ annotations: [], text: once.text });
			}),
		);
	});

	it("keeps every line it does not read, in order", () => {
		fc.assert(
			fc.property(sourceArb, (source) => {
				const { text } = takeAnnotations(source, READ);
				const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim());
				const kept = lines(text);
				for (const line of lines(source))
					if (/^@(deprecated|since|throws)/.test(line)) expect(kept).toContain(line);
				expect(text.length).toBeLessThanOrEqual(source.length);
			}),
		);
	});

	it("reads only the annotations it is asked for", () => {
		fc.assert(
			fc.property(sourceArb, (source) => {
				for (const annotation of takeAnnotations(source, OPERATION_ANNOTATIONS).annotations)
					expect(OPERATION_ANNOTATIONS.has(annotation)).toBe(true);
			}),
		);
	});
});
