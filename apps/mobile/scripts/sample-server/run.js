// Runs build.mts (the sample server's data generator) with tsx: it imports the server's
// TypeScript source, which only a build script may run. metro.config.js and jest's global setup
// call it, so the data exists before Metro or the tests need it; it skips the work when its
// inputs have not changed.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

function writeSampleServer() {
	execFileSync(process.execPath, [require.resolve("tsx/cli"), path.join(__dirname, "build.mts")], {
		stdio: "inherit",
	});
}

module.exports = { writeSampleServer };
