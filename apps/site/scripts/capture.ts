// `yarn site capture`: takes the screenshots the site shows of the whole reader (its chrome and
// its comment threads), which no component of the site can draw. It builds the server and the
// web client (`yarn build`), starts the built server on a free port with a temporary
// MDXSERVE_HOME and two documents (the example plan the iPhone app ships, and the benchmark
// report in fixtures/), opens each in Chromium in the light and the dark theme, opens the
// comment thread the site talks about and writes src/shots/<shot>-<theme>.png. It also draws
// the link preview banner (og-banner.html, beside this file) and writes public/og-image.png.
// Local only: never run in CI or on Vercel, and the PNGs are committed.
//
//   tsx scripts/capture.ts [--skip-build]
//
// --skip-build reuses the last `yarn build`.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(siteRoot, "../..");
const shotsDir = path.join(siteRoot, "src/shots");
const THEMES = ["light", "dark"] as const;
type Theme = (typeof THEMES)[number];

/** The reader's own storage key for the theme (apps/web/src/theme.ts). */
const THEME_KEY = "mdxserve-theme";

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const probe = net.createServer();
		probe.once("error", reject);
		probe.listen(0, "127.0.0.1", () => {
			const address = probe.address();
			const port = typeof address === "object" && address ? address.port : 0;
			probe.close(() => resolve(port));
		});
	});
}

async function waitForServer(origin: string, server: ChildProcess): Promise<void> {
	let exited = false;
	server.once("exit", () => {
		exited = true;
	});
	for (let attempt = 0; attempt < 150; attempt += 1) {
		if (exited) throw new Error("the mdxserve server exited before it answered");
		try {
			// The one procedure an open server answers before a browser pairs.
			if ((await fetch(`${origin}/__mdxserve/trpc/getServerInfo`)).ok) return;
		} catch {
			// not listening yet
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error("the mdxserve server did not answer in 30 seconds");
}

/** The fixture documents, in a folder named `docs` so no path of the visitor's machine is shown. */
function writeFixtures(root: string): void {
	const docs = path.join(root, "docs");
	fs.mkdirSync(docs, { recursive: true });
	fs.copyFileSync(
		path.join(repoRoot, "apps/mobile/sample-server/01-example-plan.mdx"),
		path.join(docs, "resize-photos.mdx"),
	);
	fs.copyFileSync(
		path.join(siteRoot, "fixtures/upload-benchmark.md"),
		path.join(docs, "upload-benchmark.md"),
	);
}

/** The moment every shot is taken at, so the threads' ages ("2d", "48m") never change. */
const SHOT_TIME = new Date("2026-11-30T16:00:00Z");

/**
 * The plan with the comments panel open on the thread about "keeps the original on the device".
 * The top bar (it shows the port) is cropped out.
 */
async function shootPlan(page: Page, url: string, out: string) {
	await page.goto(url, { waitUntil: "networkidle" });
	await page.getByLabel("Toggle sidebar").click();
	await page
		.getByLabel(/^Comments/)
		.first()
		.click();
	await page.waitForTimeout(800);
	await page.getByRole("heading", { name: "Approach" }).evaluate((heading) => {
		window.scrollTo({
			top: heading.getBoundingClientRect().top + window.scrollY - 66,
			behavior: "instant",
		});
	});
	await page.waitForTimeout(1500);
	const { width, height } = page.viewportSize() ?? { width: 960, height: 660 };
	await page.screenshot({ path: out, clip: { x: 0, y: 52, width, height: height - 52 } });
}

/** The benchmark table with the popover open on the 11.8 s cell, which the thread asks about. */
async function shootBenchmark(page: Page, url: string, out: string) {
	await page.goto(url, { waitUntil: "networkidle" });
	await page.getByLabel("Toggle sidebar").click();
	const cell = page.getByText("11.8").first();
	await cell.evaluate((element) => element.scrollIntoView({ block: "center" }));
	await page.waitForTimeout(600);
	await cell.click();
	await page.waitForTimeout(1500);
	await page.screenshot({ path: out, clip: { x: 135, y: 84, width: 700, height: 596 } });
}

/** A font file as a `data:` URL, so the banner page loads nothing from disk or the network. */
function fontUrl(file: string): string {
	const bytes = fs.readFileSync(path.join(repoRoot, "node_modules/@fontsource-variable", file));
	return `data:font/woff2;base64,${bytes.toString("base64")}`;
}

/** The image link previews show (the og:image of index.html): og-banner.html at 1200 x 630. */
async function drawBanner(browser: Browser, out: string) {
	const html = fs
		.readFileSync(path.join(siteRoot, "scripts/og-banner.html"), "utf8")
		.replace("MANROPE_URL", fontUrl("manrope/files/manrope-latin-wght-normal.woff2"))
		.replace("MONO_URL", fontUrl("jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2"));
	const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
	await page.setContent(html);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: out });
	await page.close();
}

const skipBuild = process.argv.includes("--skip-build");
if (!skipBuild) execFileSync("yarn", ["build"], { cwd: repoRoot, stdio: "inherit" });

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-site-"));
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
writeFixtures(scratch);
/** A served folder's pages live under its own absolute path. */
const docsUrl = path.join(fs.realpathSync(scratch), "docs");
const server = spawn(
	process.execPath,
	[
		path.join(repoRoot, "packages/server/dist/cli.js"),
		"serve",
		"-p",
		String(port),
		"-w",
		path.join(scratch, "docs"),
		"--auth",
		"open",
		"--no-advertise",
		"--no-tailscale",
	],
	{
		stdio: "inherit",
		env: { ...process.env, MDXSERVE_HOME: path.join(scratch, "home"), NO_UPDATE_NOTIFIER: "1" },
	},
);

try {
	await waitForServer(origin, server);
	const browser = await chromium.launch();
	try {
		/** Each shot gets a fresh browser profile: the reader remembers which panels are open. */
		const shoot = async (options: {
			theme: Theme;
			take: typeof shootPlan;
			document: string;
			viewport: { width: number; height: number };
			scale: number;
			out: string;
		}) => {
			const context = await browser.newContext({
				viewport: options.viewport,
				deviceScaleFactor: options.scale,
				colorScheme: options.theme,
			});
			await context.addInitScript(
				([key, value]) => localStorage.setItem(key, value),
				[THEME_KEY, options.theme],
			);
			const page = await context.newPage();
			// An open server pairs a new browser on its first visit; do it before the shot.
			await page.goto(`${origin}/pair`);
			// Paired, it leaves /pair for /, which a server with one root redirects to that root.
			await page.waitForURL((url) => url.pathname !== "/pair");
			await page.clock.setFixedTime(SHOT_TIME);
			await options.take(page, `${origin}${docsUrl}/${options.document}`, options.out);
			await context.close();
		};
		for (const theme of THEMES) {
			await shoot({
				theme,
				take: shootPlan,
				document: "resize-photos.mdx",
				viewport: { width: 960, height: 660 },
				scale: 2,
				out: path.join(shotsDir, `hero-thread-${theme}.png`),
			});
			await shoot({
				theme,
				take: shootBenchmark,
				document: "upload-benchmark.md",
				viewport: { width: 960, height: 720 },
				scale: 2,
				out: path.join(shotsDir, `guide-thread-${theme}.png`),
			});
		}
		await drawBanner(browser, path.join(siteRoot, "public/og-image.png"));
	} finally {
		await browser.close();
	}
} finally {
	server.kill("SIGTERM");
	fs.rmSync(scratch, { recursive: true, force: true });
}
