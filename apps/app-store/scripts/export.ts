// `yarn app-store export`: builds the Storybook, opens each shot's story in Chromium at its exact
// size and writes the image, opaque (App Store Connect refuses an alpha channel):
//
// - a shot with a capture goes to `screenshots/<shot>.png`, which is committed: it is what
//   `yarn app-store metadata` and the App Store sync workflow upload.
//   A Duo or iPad shot is framed in Apple's bezel (`bezels/`, gitignored): export refuses to
//   write a captured Duo or iPad shot without it.
// - a shot without one (its frame is a placeholder) goes to `out/<shot>.png`, gitignored, for a
//   look only. It never overwrites the committed image, so a clone without the captures cannot
//   replace the real screenshots with placeholders, and a shot never committed is never uploaded.
//
//   tsx scripts/export.ts [--skip-build]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";
import { SHOTS, type Shot } from "../src/shots.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const staticDir = path.join(storeRoot, "storybook-static");
const committedDir = path.join(storeRoot, "screenshots");
const outDir = path.join(storeRoot, "out");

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
function serveStatic(): Promise<{ origin: string; close: () => void }> {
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

/** The story's id, as Storybook derives it from the title "Store/Shots" and the export name. */
function storyId(shot: Shot): string {
	return `store-shots--${shot.id}`;
}

async function main() {
	if (!process.argv.includes("--skip-build"))
		execFileSync("yarn", ["build-storybook"], { cwd: storeRoot, stdio: "inherit" });
	fs.mkdirSync(outDir, { recursive: true });
	fs.mkdirSync(committedDir, { recursive: true });
	const { origin, close } = await serveStatic();
	const browser = await chromium.launch();
	try {
		for (const shot of SHOTS) {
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
			// A real image is never framed in the drawn phone when Apple's bezel belongs there: that
			// would replace the committed image with a worse one.
			if (!placeholder && (await frame.getAttribute("data-bezel")) === "missing")
				throw new Error(
					`${shot.id}: Apple's bezel is missing from apps/app-store/bezels/ (AGENTS.md, "App Store listing", says where to get it)`,
				);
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

await main();
