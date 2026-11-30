import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { zxCommandRunner } from "../../src/setup/runner.js";

let tmp: string | undefined;
afterEach(() => {
	if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
	tmp = undefined;
});

/** Device and inode of fds 0–2: two processes share a stream exactly when these match. */
function streamIds(): string[] {
	return [0, 1, 2].map((fd) => {
		const stat = fs.fstatSync(fd);
		return `${stat.dev}:${stat.ino}`;
	});
}

describe("zxCommandRunner", () => {
	const runner = zxCommandRunner();

	it("returns the exit code without throwing", async () => {
		const result = await runner.run(process.execPath, ["-e", "process.exit(3)"], {
			stdio: "captured",
		});
		expect(result.code).toBe(3);
	});

	it("captures stdout", async () => {
		const result = await runner.run(process.execPath, ["-e", "console.log('hello')"], {
			stdio: "captured",
		});
		expect(result.stdout).toBe("hello\n");
	});

	it("captures stderr", async () => {
		const result = await runner.run(process.execPath, ["-e", "console.error('boom')"], {
			stdio: "captured",
		});
		expect(result.stderr).toContain("boom");
	});

	it("gives a terminal run this process's stdin, stdout and stderr", async () => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-runner-"));
		const out = path.join(tmp, "ids.json");
		const script = `const fs = require("node:fs");
fs.writeFileSync(process.argv[1], JSON.stringify([0, 1, 2].map((fd) => {
	const stat = fs.fstatSync(fd);
	return stat.dev + ":" + stat.ino;
})));
process.exit(4);`;
		const result = await runner.run(process.execPath, ["-e", script, out], { stdio: "terminal" });
		expect(result).toEqual({ code: 4, stdout: "", stderr: "" });
		expect(JSON.parse(fs.readFileSync(out, "utf8"))).toEqual(streamIds());
	});

	it("reports a terminal run that cannot start as exit 127", async () => {
		const result = await runner.run("mdxserve-definitely-missing-xyz", [], { stdio: "terminal" });
		expect(result.code).toBe(127);
	});

	it("finds node and not a missing binary", async () => {
		expect(await runner.which("mdxserve-definitely-missing-xyz")).toBeUndefined();
		expect(typeof (await runner.which("node"))).toBe("string");
	});
});
