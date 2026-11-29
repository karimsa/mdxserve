import { describe, expect, it, vi } from "vitest";
import { TRPCClientError } from "@trpc/client";
import { createLocalApiClient } from "../local-api";

const ROOTS = { roots: [{ name: "Examples", dir: "/sample/Examples" }] };

describe("createLocalApiClient", () => {
	it("answers a query with its handler, typed by the router", async () => {
		const listRoots = vi.fn(async () => ({ kind: "ok" as const, value: ROOTS }));
		const client = createLocalApiClient({ listRoots });
		await expect(client.listRoots.query()).resolves.toEqual(ROOTS);
		expect(listRoots).toHaveBeenCalledTimes(1);
	});

	it("passes the input through and answers a mutation", async () => {
		const moveDocsToTrash = vi.fn(async (input: { paths: string[] }) => ({
			kind: "ok" as const,
			value: { deleted: input.paths, failed: [] },
		}));
		const client = createLocalApiClient({ moveDocsToTrash });
		await expect(client.moveDocsToTrash.mutate({ paths: ["/a.md"] })).resolves.toEqual({
			deleted: ["/a.md"],
			failed: [],
		});
		expect(moveDocsToTrash).toHaveBeenCalledWith({ paths: ["/a.md"] });
	});

	it("answers a JSON copy, so a caller cannot change the handler's state", async () => {
		const state = { roots: [{ name: "Examples", dir: "/sample/Examples", extra: undefined }] };
		const client = createLocalApiClient({
			listRoots: async () => ({ kind: "ok", value: state }),
		});
		const answer = await client.listRoots.query();
		expect(answer).not.toBe(state);
		expect(answer.roots[0]).not.toHaveProperty("extra");
		answer.roots[0].name = "changed";
		expect(state.roots[0].name).toBe("Examples");
	});

	it("fails with the server's error shape", async () => {
		const client = createLocalApiClient({
			getDocument: async () => ({
				kind: "failed",
				failure: { code: "NOT_FOUND", message: "Not found" },
			}),
		});
		const error = await client.getDocument
			.query({ path: "/x.md" })
			.catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(TRPCClientError);
		expect((error as TRPCClientError<never>).message).toBe("Not found");
		expect((error as TRPCClientError<never>).data).toMatchObject({
			code: "NOT_FOUND",
			httpStatus: 404,
			path: "getDocument",
		});
	});

	it("gives every failure code the server's HTTP status", async () => {
		const statuses = {
			BAD_REQUEST: 400,
			FORBIDDEN: 403,
			NOT_FOUND: 404,
			CONFLICT: 409,
			PAYLOAD_TOO_LARGE: 413,
			UNPROCESSABLE_CONTENT: 422,
		} as const;
		for (const [code, httpStatus] of Object.entries(statuses)) {
			const client = createLocalApiClient({
				listRoots: async () => ({
					kind: "failed",
					failure: { code: code as keyof typeof statuses, message: "x" },
				}),
			});
			const error = (await client.listRoots.query().catch((caught: unknown) => caught)) as {
				data: unknown;
			};
			expect(error.data).toMatchObject({ code, httpStatus });
		}
	});

	it("answers a procedure it has no handler for with NOT_FOUND", async () => {
		const client = createLocalApiClient({});
		const error = (await client.getServerInfo.query().catch((caught: unknown) => caught)) as {
			data: unknown;
		};
		expect(error).toBeInstanceOf(TRPCClientError);
		expect(error.data).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
	});

	it("answers a handler that throws with INTERNAL_SERVER_ERROR", async () => {
		const client = createLocalApiClient({
			listRoots: async () => {
				throw new Error("broken");
			},
		});
		const error = (await client.listRoots.query().catch((caught: unknown) => caught)) as {
			message: string;
			data: unknown;
		};
		expect(error.message).toBe("broken");
		expect(error.data).toMatchObject({ code: "INTERNAL_SERVER_ERROR", httpStatus: 500 });
	});
});
