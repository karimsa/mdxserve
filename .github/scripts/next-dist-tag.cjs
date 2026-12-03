/**
 * Whether a stable release should also become npm's `next` dist-tag, so `next` is never older
 * than `latest`. `next` moves unless it already names a newer release line: a candidate of a
 * later version (0.10.0-rc.1 while 0.9.1 is released) stays.
 */
const VERSION = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

function numbersOf(version) {
	const match = VERSION.exec(version);
	if (!match) throw new Error(`not a version: ${JSON.stringify(version)}`);
	return {
		numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
		prerelease: Boolean(match[4]),
	};
}

/** `currentNext` is the version `next` names now, or an empty string when there is none. */
function shouldMoveNext(stableVersion, currentNext) {
	const stable = numbersOf(stableVersion);
	if (stable.prerelease) throw new Error(`${stableVersion} is not a stable version`);
	if (currentNext === "") return true;
	const next = numbersOf(currentNext);
	for (let index = 0; index < 3; index += 1) {
		if (stable.numbers[index] !== next.numbers[index])
			return stable.numbers[index] > next.numbers[index];
	}
	// The same three numbers: `next` is this release's candidate, or this release already.
	return true;
}

module.exports = { shouldMoveNext };

if (require.main === module) {
	const [stableVersion, currentNext = ""] = process.argv.slice(2);
	process.stdout.write(String(shouldMoveNext(stableVersion, currentNext.trim())));
}
