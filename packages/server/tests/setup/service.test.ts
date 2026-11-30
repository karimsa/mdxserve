import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SetupService } from "../../src/setup/service.js";
import { fakeRunner } from "./fake-runner.js";

let pkgRoot: string | undefined;
afterEach(async () => {
	if (pkgRoot) await fs.rm(pkgRoot, { recursive: true, force: true });
	pkgRoot = undefined;
});

async function makePkg(skills: string[]): Promise<string> {
	pkgRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-setup-"));
	for (const name of skills) {
		await fs.mkdir(path.join(pkgRoot, "skills", name), { recursive: true });
		await fs.writeFile(path.join(pkgRoot, "skills", name, "SKILL.md"), "x");
	}
	return pkgRoot;
}

describe("SetupService", () => {
	it("installs skills and removes old MCP registrations", async () => {
		const root = await makePkg(["mdxserve"]);
		const runner = fakeRunner({ available: new Set(["claude", "codex"]), exitCodes: () => 0 });
		const result = await new SetupService({ pkgRoot: root, runner }).run({ interactive: false });
		expect(result).toEqual({
			kind: "ok",
			skills: "installed",
			cleanups: [
				{ client: "claude", status: "removed" },
				{ client: "codex", status: "removed" },
			],
		});
		expect(runner.log.map((call) => call.command)).toEqual(["npx", "claude", "codex"]);
	});

	it("reports an error with stderr when the skills install fails", async () => {
		const root = await makePkg(["mdxserve"]);
		const runner = fakeRunner({ available: new Set(["claude"]), exitCodes: () => 2 });
		const result = await new SetupService({ pkgRoot: root, runner }).run({ interactive: false });
		expect(result).toEqual({
			kind: "error",
			message: "installing skills failed (npx skills add exited 2)\nline1\nboom",
		});
		expect(runner.log).toHaveLength(1);
	});

	it("skips skills when none ship and marks missing clients", async () => {
		const root = await makePkg([]);
		const runner = fakeRunner({ available: new Set(), exitCodes: () => 0 });
		const result = await new SetupService({ pkgRoot: root, runner }).run({ interactive: false });
		expect(result).toEqual({
			kind: "ok",
			skills: "none",
			cleanups: [
				{ client: "claude", status: "not-installed" },
				{ client: "codex", status: "not-installed" },
			],
		});
		expect(runner.log).toEqual([]);
	});

	it("treats a failing cleanup as absent", async () => {
		const root = await makePkg([]);
		const runner = fakeRunner({ available: new Set(["codex"]), exitCodes: () => 1 });
		const result = await new SetupService({ pkgRoot: root, runner }).run({ interactive: false });
		expect(result).toMatchObject({
			kind: "ok",
			cleanups: [
				{ client: "claude", status: "not-installed" },
				{ client: "codex", status: "absent" },
			],
		});
	});
});

describe("SetupService oxmgr", () => {
	const listing = (names: string[]) => JSON.stringify(names.map((name) => ({ name })));

	it("reports oxmgr absent without running anything", async () => {
		const runner = fakeRunner({ available: new Set(), exitCodes: () => 0 });
		const service = new SetupService({ pkgRoot: "/pkg", runner });
		expect(await service.detectOxmgr()).toEqual({ kind: "absent" });
		expect(runner.log).toEqual([]);
	});

	it("offers to register mdxserve when oxmgr has no mdxserve process", async () => {
		const runner = fakeRunner({
			available: new Set(["oxmgr"]),
			exitCodes: () => 0,
			stdout: () => listing(["mdxserve-dev"]),
		});
		const service = new SetupService({ pkgRoot: "/pkg", runner });
		expect(await service.detectOxmgr()).toEqual({
			kind: "available",
			hasEntry: false,
			command: 'oxmgr start --name mdxserve "mdxserve serve"',
		});
		expect(runner.log).toEqual([{ command: "oxmgr", args: ["list", "--json"], stdio: "captured" }]);
	});

	it("restarts the existing mdxserve process rather than starting a second", async () => {
		const runner = fakeRunner({
			available: new Set(["oxmgr"]),
			exitCodes: () => 0,
			stdout: () => listing(["mdxserve"]),
		});
		const service = new SetupService({ pkgRoot: "/pkg", runner });
		expect(await service.detectOxmgr()).toMatchObject({
			hasEntry: true,
			command: "oxmgr restart mdxserve",
		});
		expect(await service.startUnderOxmgr(true)).toEqual({ kind: "ok" });
		expect(runner.log.at(-1)).toEqual({
			command: "oxmgr",
			args: ["restart", "mdxserve"],
			stdio: "captured",
		});
	});

	it("reports an unreadable oxmgr list as unknown", async () => {
		const runner = fakeRunner({ available: new Set(["oxmgr"]), exitCodes: () => 1 });
		const service = new SetupService({ pkgRoot: "/pkg", runner });
		expect(await service.detectOxmgr()).toEqual({
			kind: "unknown",
			message: "could not read `oxmgr list --json`",
		});
	});

	it("reports a failed start with its stderr", async () => {
		const runner = fakeRunner({ available: new Set(["oxmgr"]), exitCodes: () => 3 });
		const service = new SetupService({ pkgRoot: "/pkg", runner });
		expect(await service.startUnderOxmgr(false)).toEqual({
			kind: "error",
			message: 'oxmgr start --name mdxserve "mdxserve serve" exited 3\nline1\nboom',
		});
	});
});
