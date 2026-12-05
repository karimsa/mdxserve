// The export loop every store's `scripts/export.ts` runs: builds the workspace's Storybook, opens
// each shot's story in Chromium at its exact size and writes the image, opaque (the stores refuse
// an alpha channel):
//
// - a shot with a capture goes to `screenshots/<shot>.png`, which is committed.
// - a shot without one (its frame is a placeholder) goes to `out/<shot>.png`, gitignored, for a
//   look only. It never overwrites the committed image, so a clone without the captures cannot
//   replace the real screenshots with placeholders.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { Locator } from "playwright";
import { chromium } from "playwright";
import sharp from "sharp";
import type { Size } from "./frame-geometry";

const TYPES: Record<string, string> = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".png": "image/png",
	".svg": "image/svg+xml",
	".woff2": "font/woff2",
};

/** Serves the built Storybook on a free loopback port: its modules do not load from file://. */
function serveStatic(staticDir: string): Promise<{ origin: string; close: () => void }> {
	const server = http.createServer((request, response) => {
		const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
		const file = path.join(staticDir, pathname === "/" ? "index.html" : pathname);
		if (!file.startsWith(staticDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, {
			"content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
		});
		fs.createReadStream(file).pipe(response);
	});
	return new Promise((resolve) => {
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			resolve({ origin: `http://127.0.0.1:${port}`, close: () => server.close() });
		});
	});
}

export interface ExportOptions {
	/** The store workspace: it holds `storybook-static/`, `screenshots/` and `out/`. */
	root: string;
	shots: readonly { id: string; canvas: Size }[];
	/** The story's id, as Storybook derives it from its title and export name. */
	storyId: (shot: { id: string }) => string;
	/** Throws when a captured shot's frame is not fit to commit (its `data-` attributes say). */
	check?: (frame: Locator, shot: { id: string }) => Promise<void>;
}

/** Builds the Storybook (unless `--skip-build`) and writes every shot. */
export async function exportFrames({ root, shots, storyId, check }: ExportOptions): Promise<void> {
	const staticDir = path.join(root, "storybook-static");
	const committedDir = path.join(root, "screenshots");
	const outDir = path.join(root, "out");
	if (!process.argv.includes("--skip-build"))
		execFileSync("yarn", ["build-storybook"], { cwd: root, stdio: "inherit" });
	fs.mkdirSync(outDir, { recursive: true });
	fs.mkdirSync(committedDir, { recursive: true });
	const { origin, close } = await serveStatic(staticDir);
	const browser = await chromium.launch();
	try {
		for (const shot of shots) {
			const page = await browser.newPage({
				viewport: shot.canvas,
				deviceScaleFactor: 1,
				colorScheme: "dark",
			});
			await page.goto(`${origin}/iframe.html?id=${storyId(shot)}&viewMode=story`);
			const frame = page.locator(`[data-store-frame="${shot.id}"][data-ready]`);
			await frame.waitFor({ timeout: 30_000 });
			if ((await frame.getAttribute("data-ready")) === "failed")
				throw new Error(`${shot.id}: its capture did not load`);
			const placeholder = (await frame.getAttribute("data-ready")) === "placeholder";
			if (!placeholder) await check?.(frame, shot);
			await page.evaluate(() => document.fonts.ready.then(() => undefined));
			// The bezel loads apart from the capture: wait for every image to be drawable.
			await page.evaluate(() =>
				Promise.all(Array.from(document.images, (image) => image.decode())).then(() => undefined),
			);
			const png = await frame.screenshot({ animations: "disabled" });
			const file = path.join(placeholder ? outDir : committedDir, `${shot.id}.png`);
			// A real image replaces any placeholder of it left from an earlier export.
			if (!placeholder) fs.rmSync(path.join(outDir, `${shot.id}.png`), { force: true });
			// Flatten onto the page colour and drop the alpha channel.
			await sharp(png).flatten({ background: "#000000" }).removeAlpha().png().toFile(file);
			const meta = await sharp(file).metadata();
			if (meta.width !== shot.canvas.width || meta.height !== shot.canvas.height)
				throw new Error(
					`${shot.id}: exported ${meta.width}×${meta.height}, expected ${shot.canvas.width}×${shot.canvas.height}`,
				);
			if (meta.hasAlpha) throw new Error(`${shot.id}: the exported image has an alpha channel`);
			console.log(
				`${path.relative(process.cwd(), file)}  ${meta.width}×${meta.height}, ${meta.channels} channels${placeholder ? "  (no capture: placeholder)" : ""}`,
			);
			await page.close();
		}
	} finally {
		await browser.close();
		close();
	}
}
