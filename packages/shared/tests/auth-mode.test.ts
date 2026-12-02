import { expect, it } from "vitest";
import { assert, property, string } from "fast-check";
import { AUTH_MODES, pairingKindOf } from "../auth-mode";

it("reads every mode a server reports, older ones included", () => {
	expect(pairingKindOf("code")).toBe("code");
	expect(pairingKindOf("jwt")).toBe("code");
	expect(pairingKindOf("open")).toBe("open");
	expect(pairingKindOf("none")).toBe("none");
	expect(pairingKindOf(undefined)).toBe("none");
});

it("pairs with every mode a server of this version runs in", () => {
	for (const mode of AUTH_MODES) expect(pairingKindOf(mode)).toBe(mode);
});

it("calls any other mode unknown", () => {
	const known = new Set(["code", "jwt", "open", "none"]);
	assert(
		property(string({ maxLength: 16 }), (mode) => {
			if (known.has(mode)) return;
			expect(pairingKindOf(mode)).toBe("unknown");
		}),
	);
});
