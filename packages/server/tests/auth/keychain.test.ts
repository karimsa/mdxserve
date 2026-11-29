import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assert, asyncProperty, stringMatching } from "fast-check";
import {
	KEYCHAIN_SERVICE,
	keychainStore,
	type SecurityRunner,
} from "../../src/auth/adapters/keychain.js";
import { encodeSecret, generateSigningKey } from "../../src/auth/jwt.js";

const ACCOUNT = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";

function fakeRunner(
	answer: (
		args: string[],
		input: string | undefined,
	) => { code: number; stdout?: string; stderr?: string } | Error,
) {
	const calls: Array<{ args: string[]; input: string | undefined }> = [];
	const run: SecurityRunner = async (args, input) => {
		calls.push({ args, input });
		const result = answer(args, input);
		if (result instanceof Error) throw result;
		return { code: result.code, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
	};
	return { run, calls };
}

describe("keychainStore", () => {
	it("loads with find-generic-password -w and reads the secret from stdout", async () => {
		const secret = encodeSecret(generateSigningKey());
		const { run, calls } = fakeRunner(() => ({ code: 0, stdout: `${secret}\n` }));
		expect(await keychainStore({ platform: "darwin", run }).load(ACCOUNT)).toEqual({
			kind: "ok",
			secret,
		});
		expect(calls[0].args).toEqual([
			"find-generic-password",
			"-s",
			KEYCHAIN_SERVICE,
			"-a",
			ACCOUNT,
			"-w",
		]);
	});

	it("reads exit 44 as absent and anything else as unavailable with security's message", async () => {
		const absent = fakeRunner(() => ({
			code: 44,
			stderr: "The specified item could not be found",
		}));
		expect(await keychainStore({ platform: "darwin", run: absent.run }).load(ACCOUNT)).toEqual({
			kind: "absent",
		});
		const locked = fakeRunner(() => ({
			code: 36,
			stderr: "security: User interaction is not allowed.\n",
		}));
		expect(await keychainStore({ platform: "darwin", run: locked.run }).load(ACCOUNT)).toEqual({
			kind: "unavailable",
			message: "security: User interaction is not allowed. (exit 36)",
		});
	});

	it("reads a timeout or a failed start as unavailable", async () => {
		const timeout = fakeRunner(() => new Error("Agent timed out; retry or choose another agent"));
		expect(await keychainStore({ platform: "darwin", run: timeout.run }).load(ACCOUNT)).toEqual({
			kind: "unavailable",
			message: "security did not answer within 5 seconds",
		});
		const missing = fakeRunner(() => new Error("Agent executable could not be started"));
		expect((await keychainStore({ platform: "darwin", run: missing.run }).load(ACCOUNT)).kind).toBe(
			"unavailable",
		);
	});

	it("runs nothing off macOS", async () => {
		const { run, calls } = fakeRunner(() => ({ code: 0 }));
		const store = keychainStore({ platform: "linux", run });
		expect((await store.load(ACCOUNT)).kind).toBe("unavailable");
		expect((await store.save(ACCOUNT, encodeSecret(generateSigningKey()))).kind).toBe(
			"unavailable",
		);
		expect((await store.remove(ACCOUNT)).kind).toBe("unavailable");
		expect(calls).toEqual([]);
	});

	it("saves through security -i on stdin, without -U unless replacing", async () => {
		const secret = encodeSecret(generateSigningKey());
		const { run, calls } = fakeRunner(() => ({ code: 0 }));
		const store = keychainStore({ platform: "darwin", run });
		expect(await store.save(ACCOUNT, secret)).toEqual({ kind: "ok" });
		expect(await store.save(ACCOUNT, secret, { replace: true })).toEqual({ kind: "ok" });
		expect(calls.map((call) => call.args)).toEqual([["-i"], ["-i"]]);
		expect(calls[0].input).toBe(
			`add-generic-password -s ${KEYCHAIN_SERVICE} -a ${ACCOUNT} -l "mdxserve signing key" -w ${secret}\n`,
		);
		expect(calls[1].input).toContain("add-generic-password -U -s");
	});

	it("never repeats the secret in a failure message", async () => {
		const secret = encodeSecret(generateSigningKey());
		const { run } = fakeRunner((_, input) => ({ code: 45, stderr: `could not run: ${input}` }));
		const saved = await keychainStore({ platform: "darwin", run }).save(ACCOUNT, secret);
		expect(saved.kind).toBe("unavailable");
		expect(JSON.stringify(saved)).not.toContain(secret);
	});

	it("refuses to put anything but a v1 secret and a server id on the command line it writes", async () => {
		const { run, calls } = fakeRunner(() => ({ code: 0 }));
		const store = keychainStore({ platform: "darwin", run });
		expect((await store.save(ACCOUNT, "v1.abcdefgh.abc\n delete-keychain")).kind).toBe(
			"unavailable",
		);
		expect((await store.save("x -s other", encodeSecret(generateSigningKey()))).kind).toBe(
			"unavailable",
		);
		expect(calls).toEqual([]);
	});

	it("removes with delete-generic-password, and a missing item is fine", async () => {
		const { run, calls } = fakeRunner(() => ({ code: 44 }));
		expect(await keychainStore({ platform: "darwin", run }).remove(ACCOUNT)).toEqual({
			kind: "ok",
		});
		expect(calls[0].args).toEqual([
			"delete-generic-password",
			"-s",
			KEYCHAIN_SERVICE,
			"-a",
			ACCOUNT,
		]);
	});

	it("never puts the secret in a process argument (K7)", async () => {
		await assert(
			asyncProperty(stringMatching(/^[A-Za-z0-9_-]{40,120}$/), async (body) => {
				const secret = `v1.abcdefgh.${body}`;
				const { run, calls } = fakeRunner(() => ({ code: 0, stdout: secret }));
				const store = keychainStore({ platform: "darwin", run });
				await store.save(ACCOUNT, secret);
				await store.save(ACCOUNT, secret, { replace: true });
				await store.load(ACCOUNT);
				await store.remove(ACCOUNT);
				for (const call of calls)
					for (const argument of call.args) expect(argument).not.toContain(body);
			}),
		);
	});
});

// Saves, loads and removes a real item under a random account. Only on a Mac, only on request:
// MDXSERVE_TEST_KEYCHAIN=1 yarn workspace @karimsa/mdxserve vitest run tests/auth/keychain.test.ts
describe.runIf(process.platform === "darwin" && process.env.MDXSERVE_TEST_KEYCHAIN === "1")(
	"the real keychain",
	() => {
		it("saves, loads and removes an item", async () => {
			const account = randomUUID();
			const secret = encodeSecret(generateSigningKey());
			const store = keychainStore();
			try {
				expect(await store.save(account, secret)).toEqual({ kind: "ok" });
				expect(await store.load(account)).toEqual({ kind: "ok", secret });
				expect((await store.save(account, secret)).kind).toBe("unavailable");
			} finally {
				expect(await store.remove(account)).toEqual({ kind: "ok" });
			}
			expect(await store.load(account)).toEqual({ kind: "absent" });
		});
	},
);
