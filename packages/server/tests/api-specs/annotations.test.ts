import { describe, expect, it } from "vitest";
import {
	OPERATION_ANNOTATIONS,
	TAG_ANNOTATIONS,
	takeAnnotations,
} from "../../src/api-specs/annotations.js";

describe("takeAnnotations (TS10)", () => {
	it("takes a kind out of a tag's description and keeps the rest", () => {
		expect(takeAnnotations("Sends mail on behalf of a team.\n@trait\n", TAG_ANNOTATIONS)).toEqual({
			annotations: ["trait"],
			text: "Sends mail on behalf of a team.\n",
		});
	});

	it("reads a line that starts with the annotation once trimmed", () => {
		expect(takeAnnotations("  @static  ", OPERATION_ANNOTATIONS)).toEqual({
			annotations: ["static"],
			text: "",
		});
		expect(takeAnnotations("@static", OPERATION_ANNOTATIONS).annotations).toEqual(["static"]);
	});

	it("keeps an annotation the explorer does not read, word for word", () => {
		const source =
			"Invites someone.\n@deprecated use invite_many\n@since 2.0\n@throws InviteError\n";
		expect(takeAnnotations(source, OPERATION_ANNOTATIONS)).toEqual({
			annotations: [],
			text: source,
		});
	});

	it("reads only the annotations of the place it is given", () => {
		expect(takeAnnotations("@static\n@class", TAG_ANNOTATIONS)).toEqual({
			annotations: ["class"],
			text: "@static\n",
		});
		expect(takeAnnotations("@static\n@class", OPERATION_ANNOTATIONS)).toEqual({
			annotations: ["static"],
			text: "@class",
		});
	});

	it("reads no annotation in the middle of a sentence or of a longer word", () => {
		for (const source of ["A @trait of the mailer.", "@traits are read elsewhere", "@class-like"])
			expect(takeAnnotations(source, TAG_ANNOTATIONS)).toEqual({
				annotations: [],
				text: source,
			});
	});

	it("returns every kind written, in order, so the first can win (TS12)", () => {
		expect(takeAnnotations("@interface\nText.\n@class\n", TAG_ANNOTATIONS)).toEqual({
			annotations: ["interface", "class"],
			text: "Text.\n",
		});
	});

	it("leaves a line inside a fenced code block alone", () => {
		const source = "Example:\n\n```ts\n@static\n```\n~~~\n@class\n~~~\n@abstract\n";
		expect(takeAnnotations(source, new Set([...TAG_ANNOTATIONS, "static"]))).toEqual({
			annotations: ["abstract"],
			text: "Example:\n\n```ts\n@static\n```\n~~~\n@class\n~~~\n",
		});
	});

	it("keeps Windows line endings", () => {
		expect(takeAnnotations("One.\r\n@static\r\nTwo.", OPERATION_ANNOTATIONS).text).toBe(
			"One.\r\nTwo.",
		);
	});
});
