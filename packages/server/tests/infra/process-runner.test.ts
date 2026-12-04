import { it, expect } from "vitest";
import os from "node:os";
import { runPicker, runProcess } from "../../src/infra/process-runner.js";
it("passes user input on stdin without interpreting it as shell", async () => {
	const content = '$(touch forbidden) `echo nope` ; "literal"';
	const result = await runProcess(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], {
		cwd: os.tmpdir(),
		signal: new AbortController().signal,
		timeoutMs: 2000,
		input: content,
	});
	expect(result).toEqual({ code: 0, stdout: content, stderr: "" });
});
it("keeps the ENOENT code when the executable does not exist", async () => {
	await expect(
		runProcess("/nonexistent/mdxserve-no-such-binary", [], {
			cwd: os.tmpdir(),
			signal: new AbortController().signal,
			timeoutMs: 2000,
		}),
	).rejects.toMatchObject({ code: "ENOENT" });
});
it("terminates a cancelled process", async () => {
	const abort = new AbortController();
	const pending = runProcess(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
		cwd: os.tmpdir(),
		signal: abort.signal,
		timeoutMs: 2000,
	});
	abort.abort();
	await expect(pending).rejects.toThrow("cancelled");
});
it("enforces time and output bounds", async () => {
	await expect(
		runProcess(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
			cwd: os.tmpdir(),
			signal: new AbortController().signal,
			timeoutMs: 20,
		}),
	).rejects.toThrow("timed out");
	await expect(
		runProcess(process.execPath, ["-e", 'console.log("a".repeat(5000))'], {
			cwd: os.tmpdir(),
			signal: new AbortController().signal,
			timeoutMs: 2000,
			maxBytes: 100,
		}),
	).rejects.toThrow("limit");
});
it("keeps stdin open for a protocol exchange and stops after the response", async () => {
	const received: string[] = [];
	const result = await runProcess(
		process.execPath,
		[
			"-e",
			'process.stdin.on("data", data => { if(data.toString().trim()==="hello") console.log("ready"); else console.log("done"); });',
		],
		{
			cwd: os.tmpdir(),
			signal: new AbortController().signal,
			timeoutMs: 2000,
			input: "hello\n",
			onLine(line) {
				received.push(line);
				return line === "ready" ? { write: "next\n" } : { done: true };
			},
		},
	);
	expect(received).toEqual(["ready", "done"]);
	expect(result.code).toBe(0);
});
it("returns what the process wrote to stderr", async () => {
	const result = await runProcess(
		process.execPath,
		["-e", "process.stderr.write('locked'); process.exit(36)"],
		{
			cwd: os.tmpdir(),
			signal: new AbortController().signal,
			timeoutMs: 2000,
		},
	);
	expect(result).toEqual({ code: 36, stdout: "", stderr: "locked" });
});
it("runPicker writes its input, returns stdout and the exit code", async () => {
	const script =
		"let data='';process.stdin.on('data',(chunk)=>data+=chunk).on('end',()=>{process.stdout.write(data.toUpperCase());process.exit(3)})";
	const result = await runPicker(process.execPath, ["-e", script], "one\ntwo\n");
	expect(result.code).toBe(3);
	expect(result.stdout).toBe("ONE\nTWO\n");
});
it("runPicker resolves 127 when the command cannot be started", async () => {
	expect(await runPicker("/nonexistent/mdxserve-no-such-binary", [], "")).toEqual({
		code: 127,
		stdout: "",
	});
});
