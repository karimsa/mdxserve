import fsp from "node:fs/promises";
import path from "node:path";
import { AssetsService } from "../assets/service.js";
import type { RootInfo } from "../roots/root-info.js";

/** A spec or before spec larger than this is refused (S12). */
export const MAX_SPEC_BYTES = 5 * 1024 * 1024;

/**
 * A `before` value split into the file it names and the commit or ref to
 * read it at (S3, S4): the text after the last `@` is the ref when no file
 * exists at the whole value; otherwise the whole value is a file path.
 * `wholeExists` says whether a file exists at the whole value.
 */
export function splitBefore(
	value: string,
	wholeExists: boolean,
): { path: string; ref: string | null } {
	const at = value.lastIndexOf("@");
	if (wholeExists || at === -1) return { path: value, ref: null };
	return { path: value.slice(0, at), ref: value.slice(at + 1) };
}

/**
 * The absolute path a path written in a document (or in a spec's `$ref`)
 * names, resolved against the folder of `fromFile` as an image's `src` is:
 * each `/`-separated segment percent-decoded where it can be.
 */
export function resolveWritten(fromFile: string, written: string): string {
	const segments = written.split("/").map((segment) => {
		try {
			return decodeURIComponent(segment);
		} catch {
			return segment;
		}
	});
	return path.resolve(path.dirname(fromFile), segments.join(path.sep));
}

/** Whether `child` is `parent` or inside it (both absolute). */
export function within(parent: string, child: string): boolean {
	const relative = path.relative(parent, child);
	return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Why a file could not be read. A message names no path: it can reach a paired
 * device, which must never learn where a root lives on disk, and the caller
 * already names the file as the author wrote it.
 */
export type SpecFileRead =
	| { kind: "ok"; abs: string; text: string; size: number; mtimeMs: number }
	| { kind: "missing" | "outside-root"; message: string }
	| { kind: "too-large"; message: string };

/**
 * Read a spec file at absolute path `abs` under the rules an asset lookup
 * applies (S11), within the one root that holds the document: never outside
 * it, through a symlink or otherwise, never a document, a `.git` folder, an
 * environment file or a key, and in a restricted server no hidden or
 * `node_modules` segment. At most `MAX_SPEC_BYTES` (S12).
 */
export async function readSpecFile(
	root: RootInfo,
	abs: string,
	restrictedPaths: boolean,
): Promise<SpecFileRead> {
	if (!within(root.dir, abs))
		return { kind: "outside-root", message: "it is outside the document's root" };
	const located = await new AssetsService([root]).locate(abs, restrictedPaths);
	if (located.kind !== "ok") {
		const exists = await fsp.lstat(abs).then(
			() => true,
			() => false,
		);
		return exists
			? { kind: "outside-root", message: "it is not a file the server may read" }
			: { kind: "missing", message: "it does not exist" };
	}
	if (located.size > MAX_SPEC_BYTES)
		return {
			kind: "too-large",
			message: `it is ${(located.size / 1024 / 1024).toFixed(1)} MB, over the 5 MB limit`,
		};
	const text = await fsp.readFile(located.abs, "utf8").catch(() => null);
	if (text === null) return { kind: "missing", message: "it could not be read" };
	return { kind: "ok", abs: located.abs, text, size: located.size, mtimeMs: located.mtimeMs };
}
