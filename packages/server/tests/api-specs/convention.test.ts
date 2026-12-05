import { describe, expect, it } from "vitest";
import {
	checkConvention,
	conventionMessage,
	methodOf,
	type ConventionOperation,
} from "../../src/api-specs/convention.js";

function method(overrides: Partial<ConventionOperation> = {}): ConventionOperation {
	return {
		label: "InviteService.invite",
		operationId: "InviteService.invite",
		method: "POST",
		tags: ["InviteService"],
		declaresParameters: false,
		statuses: ["200", "default"],
		...overrides,
	};
}

describe("methodOf (TS6)", () => {
	it("splits <Service>.<method> when the service is among the tags", () => {
		expect(methodOf("InviteService.invite", ["InviteService"])).toEqual({
			service: "InviteService",
			method: "invite",
		});
		expect(methodOf("billing.Invoices.send", ["billing.Invoices"])).toEqual({
			service: "billing.Invoices",
			method: "send",
		});
		expect(methodOf("SessionService.__init__", ["SessionService"])).toEqual({
			service: "SessionService",
			method: "__init__",
		});
	});

	it("is null for any other operationId", () => {
		expect(methodOf("InviteService.invite", ["Invites"])).toBeNull();
		expect(methodOf("invite", ["invite"])).toBeNull();
		expect(methodOf(".invite", [""])).toBeNull();
		expect(methodOf("InviteService.", ["InviteService"])).toBeNull();
	});
});

describe("checkConvention (TS14)", () => {
	it("finds nothing in a spec that follows it", () => {
		const report = checkConvention({
			operations: [method(), method({ statuses: ["204"] })],
			tags: [{ name: "InviteService", kinds: ["class"] }],
		});
		expect(report).toEqual({ operations: [], tags: [] });
		expect(conventionMessage(report)).toBeNull();
	});

	it("names each offending operation with every reason", () => {
		const report = checkConvention({
			operations: [
				method({ label: "GET /invites", operationId: null, method: "GET" }),
				method({ label: "invite", operationId: "invite" }),
				method({ declaresParameters: true }),
				method({ statuses: ["default"] }),
				method({ statuses: ["200", "201"] }),
				method({ statuses: ["200", "404", "409", "default"] }),
			],
			tags: [],
		});
		expect(report.operations).toEqual([
			{ label: "GET /invites", reasons: ["it has no operationId", "it is a GET, not a POST"] },
			{
				label: "invite",
				reasons: ["its operationId is not <Service>.<method> with <Service> among its tags"],
			},
			{ label: "InviteService.invite", reasons: ["it declares parameters"] },
			{ label: "InviteService.invite", reasons: ["it has no 2xx response"] },
			{
				label: "InviteService.invite",
				reasons: ["it has more than one 2xx response (200, 201)"],
			},
			{
				label: "InviteService.invite",
				reasons: ["it has responses other than a 2xx and default (404, 409)"],
			},
		]);
	});

	it("names each tag with more than one kind annotation (TS12)", () => {
		const report = checkConvention({
			operations: [],
			tags: [
				{ name: "Mailer", kinds: ["trait", "class"] },
				{ name: "InviteService", kinds: ["class"] },
				{ name: "Plain", kinds: [] },
			],
		});
		expect(report.tags).toEqual([{ name: "Mailer", kinds: ["trait", "class"] }]);
		expect(conventionMessage(report)).toBe(
			"Tag Mailer has more than one kind annotation (@trait, @class): the first is used.",
		);
	});

	it("says each offender in a sentence of its own", () => {
		expect(
			conventionMessage(
				checkConvention({
					operations: [method({ method: "PUT", declaresParameters: true })],
					tags: [],
				}),
			),
		).toBe("InviteService.invite: it is a PUT, not a POST; it declares parameters.");
	});
});
