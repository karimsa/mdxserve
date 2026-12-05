import { describe, expect, it } from "vitest";
import type { ApiExplorerResult, ApiModel, Operation } from "../../api-explorer/model";
import { filterOperations, groupByTag, listOperations } from "../../api-explorer/operations";
import { describeDifference } from "../../api-explorer/release-notes";
import { methodLabel, methodRow, signature, signatureDiff } from "../../api-explorer/signature";
import { usedBy, whereUsed } from "../../api-explorer/types";
import { wording } from "../../api-explorer/wording";
import { invitesResult } from "./invites-api";
import { photoSpec } from "./photo-api";

/** A code interface in the client package (TS29–TS35): rows, signatures, filter and wording. */

function compared(result: ApiExplorerResult) {
	if (result.kind !== "ok" || !result.before || !result.differences || !result.operations)
		throw new Error("expected a comparison");
	return {
		...result,
		before: result.before,
		differences: result.differences,
		verdicts: result.operations,
	};
}

const { spec, before, differences, verdicts } = compared(invitesResult);

function method(model: ApiModel, label: string): Operation {
	const found = model.operations.find((operation) => methodLabel(operation) === label);
	if (!found) throw new Error(`no method ${label}`);
	return found;
}

const invite = method(spec, "InviteService.invite");
const normalize = method(spec, "InviteService.normalize_email");

describe("signature (TS32)", () => {
	it("writes TypeScript: optional parameters with ?, static, the result's type", () => {
		expect(signature(invite, spec, "typescript")).toEqual([
			"invite(",
			"  team_id: number,",
			"  email: string,",
			"  role?: Role,",
			"): Invite;",
		]);
		expect(signature(normalize, spec, "typescript")).toEqual([
			"static normalize_email(",
			"  email: string,",
			"): string;",
		]);
		expect(signature(method(spec, "InviteService.revoke"), spec, "typescript")).toEqual([
			"revoke(",
			"  invite_id: string,",
			"): void;",
		]);
	});

	it("writes Python: self for an instance method, @staticmethod, = None when optional", () => {
		expect(signature(invite, spec, "python")).toEqual([
			"def invite(",
			"    self,",
			"    team_id: int,",
			"    email: str,",
			"    role: Role | None = None,",
			") -> Invite: ...",
		]);
		expect(signature(normalize, spec, "python")).toEqual([
			"@staticmethod",
			"def normalize_email(",
			"    email: str,",
			") -> str: ...",
		]);
	});

	it("writes Go: a receiver for an instance method, a function for a static one, a pointer when optional", () => {
		expect(signature(invite, spec, "go")).toEqual([
			"func (i *InviteService) Invite(",
			"\tteamId int64,",
			"\temail string,",
			"\trole *Role,",
			") Invite",
		]);
		expect(signature(normalize, spec, "go")).toEqual([
			"func NormalizeEmail(",
			"\temail string,",
			") string",
		]);
		expect(signature(method(spec, "Mailer.send"), spec, "go").at(-1)).toBe(")");
	});

	it("writes Rust: &self for an instance method, Option when optional", () => {
		expect(signature(invite, spec, "rust")).toEqual([
			"pub fn invite(",
			"    &self,",
			"    team_id: i64,",
			"    email: String,",
			"    role: Option<Role>,",
			") -> Invite;",
		]);
		expect(signature(normalize, spec, "rust")).toEqual([
			"pub fn normalize_email(",
			"    email: String,",
			") -> String;",
		]);
	});

	it("writes Java: static, @Nullable and boxed when optional, camel case", () => {
		expect(signature(invite, spec, "java")).toEqual([
			"public Invite invite(",
			"    long teamId,",
			"    String email,",
			"    @Nullable Role role",
			");",
		]);
		expect(signature(normalize, spec, "java")).toEqual([
			"public static String normalizeEmail(",
			"    String email",
			");",
		]);
	});

	it("never says whether a method is asynchronous", () => {
		for (const language of ["typescript", "python", "go", "rust", "java"] as const)
			for (const operation of spec.operations)
				expect(signature(operation, spec, language).join("\n")).not.toMatch(
					/async|await|Promise|Future/,
				);
	});
});

describe("signatureDiff (TS33)", () => {
	it("draws a changed signature as a line diff, one parameter per line", () => {
		const previous = method(before, "InviteService.invite");
		expect(
			signatureDiff(
				signature(previous, before, "typescript"),
				signature(invite, spec, "typescript"),
			).map((line) => [line.mark, line.text]),
		).toEqual([
			["same", "invite("],
			["removed", "  team_id: string,"],
			["added", "  team_id: number,"],
			["same", "  email: string,"],
			["same", "  role?: Role,"],
			["same", "): Invite;"],
		]);
	});

	it("marks every line of a method only one side has", () => {
		expect(signatureDiff(null, ["a(", ")"]).map((line) => line.mark)).toEqual(["added", "added"]);
		expect(signatureDiff(["a()"], null).map((line) => line.mark)).toEqual(["removed"]);
	});
});

describe("methodRow (TS30)", () => {
	it("says the name, the parameters' names and the result's type in the Code language", () => {
		expect(methodRow(invite, spec, "typescript")).toEqual({
			isStatic: false,
			name: "invite",
			parameters: ["team_id", "email", "role"],
			result: "Invite",
		});
		expect(methodRow(normalize, spec, "python")).toMatchObject({ isStatic: true, result: "str" });
		expect(methodRow(method(spec, "InviteService.revoke"), spec, "typescript").result).toBe("void");
		expect(methodRow(method(spec, "InviteService.revoke"), spec, "go").result).toBe("");
	});
});

describe("filtering and grouping a code interface", () => {
	const rows = listOperations(spec, before, verdicts);

	it("matches a method's name and its service (TS30)", () => {
		const shown = (text: string) =>
			filterOperations(rows, { text, tags: [], changedOnly: false }).map((row) =>
				methodLabel(row.operation),
			);
		expect(shown("normalize")).toEqual(["InviteService.normalize_email"]);
		expect(shown("mailer send")).toEqual(["Mailer.send"]);
		expect(shown("inviteservice revoke")).toEqual(["InviteService.revoke"]);
	});

	it("groups by service with its kind (TS29)", () => {
		expect(
			groupByTag(spec, before, rows).map((group) => [
				group.name,
				group.kind,
				group.operations.map((row) => row.operation.name),
			]),
		).toEqual([
			["Mailer", "trait", ["send"]],
			["InviteService", "class", ["new", "invite", "revoke", "normalize_email"]],
		]);
		expect(groupByTag(photoSpec, null, listOperations(photoSpec, null, null))[0]?.kind).toBeNull();
	});
});

describe("Used by in a code interface", () => {
	it("says input, result and the error's type where an HTTP API says request and a status", () => {
		expect(usedBy(spec, "InviteError").map((use) => whereUsed(use, spec))).toEqual([
			"InviteError",
			"InviteError",
		]);
		expect(usedBy(spec, "Invite").map((use) => whereUsed(use, spec))).toEqual(["result"]);
		expect(usedBy(spec, "MailerHandle").map((use) => whereUsed(use, spec))).toEqual(["input"]);
	});

	it("is unchanged for an HTTP API", () => {
		expect(usedBy(photoSpec, "Album").map((use) => whereUsed(use, photoSpec))).toContain("201");
	});
});

describe("differences in a code interface's words (TS35)", () => {
	const sentence = (id: string) => {
		const difference = differences.find((candidate) => candidate.id === id);
		if (!difference) throw new Error(`no difference ${id}`);
		return describeDifference(difference, spec, before);
	};

	it("names a parameter, an error by its type and an added method", () => {
		expect(sentence("POST /InviteService/invite parameters team_id")).toEqual({
			subject: "team_id",
			text: "string → integer",
			place: "parameter",
		});
		expect(sentence("POST /InviteService/invite response:default:MailError")).toEqual({
			subject: null,
			text: "Error MailError added",
			place: null,
		});
		expect(sentence("POST /InviteService/revoke operation")).toEqual({
			subject: null,
			text: "Method added",
			place: null,
		});
	});

	it("says callers and the implementation where an HTTP API says clients and the server", () => {
		const code = wording("code");
		const http = wording("http");
		expect([code.breaks, code.needs, code.client, code.server]).toEqual([
			"breaks existing callers",
			"needs the new implementation",
			"Caller",
			"Implementation",
		]);
		expect([http.breaks, http.needs, http.client, http.server]).toEqual([
			"breaks existing clients",
			"needs the new server",
			"Client",
			"Server",
		]);
		expect(code.needsSub("1", "2")).toBe(
			"A caller written for 2 fails against an implementation still on 1.",
		);
		for (const [key, value] of Object.entries(code))
			if (typeof value === "string") expect(value, key).not.toMatch(/\bclients?\b|\bserver\b/i);
	});
});
