import { createTRPCClient, TRPCClientError, type TRPCClient, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { TRPC_ERROR_CODES_BY_KEY } from "@trpc/server/rpc";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
// This package may only import types from the server (AGENTS.md).
import type { AppRouter } from "@karimsa/mdxserve/src/api/router";

export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;

/** What an in-process procedure fails with: the code and message the server would send. */
export interface LocalFailure {
	code:
		| "NOT_FOUND"
		| "CONFLICT"
		| "BAD_REQUEST"
		| "FORBIDDEN"
		| "PAYLOAD_TOO_LARGE"
		| "UNPROCESSABLE_CONTENT";
	message: string;
}

export type LocalResult<Output> =
	{ kind: "ok"; value: Output } | { kind: "failed"; failure: LocalFailure };

export type LocalHandlers<Procedure extends keyof RouterInputs> = {
	[Name in Procedure]: (input: RouterInputs[Name]) => Promise<LocalResult<RouterOutputs[Name]>>;
};

/** Each code's HTTP status, as the server's HTTP adapter sends it. */
const HTTP_STATUS: Record<LocalFailure["code"] | "INTERNAL_SERVER_ERROR", number> = {
	BAD_REQUEST: 400,
	FORBIDDEN: 403,
	NOT_FOUND: 404,
	CONFLICT: 409,
	PAYLOAD_TOO_LARGE: 413,
	UNPROCESSABLE_CONTENT: 422,
	INTERNAL_SERVER_ERROR: 500,
};

function clientError(
	code: keyof typeof HTTP_STATUS,
	message: string,
	path: string,
): TRPCClientError<AppRouter> {
	return TRPCClientError.from({
		error: {
			message,
			code: TRPC_ERROR_CODES_BY_KEY[code],
			data: { code, httpStatus: HTTP_STATUS[code], path },
		},
	});
}

/**
 * A client whose one link answers each call with `handlers`: the result is a JSON copy (as if it
 * had crossed the wire), a failure is a `TRPCClientError` shaped as the server's (`data.code`,
 * `data.httpStatus`), and a procedure with no handler is NOT_FOUND, as an HTTP server answers a
 * path it has not got. A handler that throws is INTERNAL_SERVER_ERROR.
 */
export function createLocalApiClient<Procedure extends keyof RouterInputs>(
	handlers: LocalHandlers<Procedure>,
): TRPCClient<AppRouter> {
	const answer = handlers as unknown as Partial<
		Record<string, (input: unknown) => Promise<LocalResult<unknown>>>
	>;
	const link: TRPCLink<AppRouter> =
		() =>
		({ op }) =>
			observable((observer) => {
				let open = true;
				const handler = Object.prototype.hasOwnProperty.call(answer, op.path)
					? answer[op.path]
					: undefined;
				const run = handler
					? handler(op.input)
					: Promise.resolve<LocalResult<unknown>>({
							kind: "failed",
							failure: { code: "NOT_FOUND", message: `No "${op.path}" procedure` },
						});
				run.then(
					(result) => {
						if (!open) return;
						if (result.kind === "failed") {
							observer.error(clientError(result.failure.code, result.failure.message, op.path));
							return;
						}
						const value: unknown =
							result.value === undefined ? undefined : JSON.parse(JSON.stringify(result.value));
						observer.next({ result: { type: "data", data: value } });
						observer.complete();
					},
					(error: unknown) => {
						if (!open) return;
						const message = error instanceof Error ? error.message : String(error);
						observer.error(clientError("INTERNAL_SERVER_ERROR", message, op.path));
					},
				);
				return () => {
					open = false;
				};
			});
	return createTRPCClient<AppRouter>({ links: [link] });
}
