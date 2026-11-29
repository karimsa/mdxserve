import type http from "node:http";
import { describe, expect, it } from "vitest";
import {
	cookieNames,
	isHttpsRequest,
	readCredential,
	readSocketCredential,
	sessionCookies,
} from "../../src/http/credentials.js";

const names = cookieNames("5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e");
const request = (headers: http.IncomingHttpHeaders) => ({ headers }) as http.IncomingMessage;

it("names the cookies after the server id's first 8 hex digits", () => {
	expect(names).toEqual({ auth: "mdxserve_auth_5b0c7a4e", refresh: "mdxserve_refresh_5b0c7a4e" });
});

describe("readCredential", () => {
	it("reads a Bearer header first, else the auth cookie", () => {
		expect(
			readCredential(
				request({ authorization: "Bearer abc.def.ghi", cookie: `${names.auth}=zzz` }),
				names,
			),
		).toEqual({ token: "abc.def.ghi", via: "header" });
		expect(
			readCredential(request({ cookie: `other=1; ${names.auth}=abc.def.ghi; x=2` }), names),
		).toEqual({ token: "abc.def.ghi", via: "cookie" });
		expect(
			readCredential(request({ cookie: "mdxserve_auth_00000000=abc" }), names),
		).toBeUndefined();
		expect(readCredential(request({}), names)).toBeUndefined();
	});

	it("never falls back from a malformed header to the cookie", () => {
		for (const authorization of ["Basic abc", "Bearer", "Bearer a b", "bearer abc"]) {
			expect(
				readCredential(request({ authorization, cookie: `${names.auth}=good` }), names),
			).toEqual({ token: "", via: "header" });
		}
	});

	it("reads a socket's auth.token before its cookie", () => {
		expect(readSocketCredential(request({ cookie: `${names.auth}=c` }), "t", names)).toEqual({
			token: "t",
			via: "socket",
		});
		expect(readSocketCredential(request({ cookie: `${names.auth}=c` }), undefined, names)).toEqual({
			token: "c",
			via: "cookie",
		});
		expect(readSocketCredential(request({}), 42, names)).toBeUndefined();
	});
});

it("sets Secure for a tailnet host or a same-machine proxy that says https", () => {
	const tailnetHosts = new Set(["box.tail1.ts.net"]);
	expect(
		isHttpsRequest(request({ host: "box.tail1.ts.net" }), { sameMachine: true, tailnetHosts }),
	).toBe(true);
	expect(
		isHttpsRequest(request({ host: "127.0.0.1:4040", "x-forwarded-proto": "https" }), {
			sameMachine: true,
			tailnetHosts,
		}),
	).toBe(true);
	expect(
		isHttpsRequest(request({ host: "192.168.1.5:4040", "x-forwarded-proto": "https" }), {
			sameMachine: false,
			tailnetHosts,
		}),
	).toBe(false);
	expect(
		isHttpsRequest(request({ host: "127.0.0.1:4040" }), { sameMachine: true, tailnetHosts }),
	).toBe(false);
});

it("writes both cookies with their attributes, and clears them", () => {
	const headers: string[] = [];
	const res = {
		appendHeader: (_: string, value: string[]) => headers.push(...value),
	} as unknown as http.ServerResponse;
	const cookies = sessionCookies(request({ cookie: `${names.refresh}=r.r.r` }), res, {
		names,
		secure: true,
	});
	expect(cookies.refreshToken()).toBe("r.r.r");
	cookies.set({
		authToken: "a.a.a",
		refreshToken: "r.r.r",
		authTokenExpiresIn: 3600,
		refreshTokenExpiresIn: 100,
	});
	cookies.clear();
	expect(headers).toEqual([
		`${names.auth}=a.a.a; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600; Secure`,
		`${names.refresh}=r.r.r; Path=/__mdxserve/trpc/refreshSession; HttpOnly; SameSite=Strict; Max-Age=100; Secure`,
		`${names.auth}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`,
		`${names.refresh}=; Path=/__mdxserve/trpc/refreshSession; HttpOnly; SameSite=Strict; Max-Age=0; Secure`,
	]);
});
