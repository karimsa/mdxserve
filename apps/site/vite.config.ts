import { fileURLToPath } from "node:url";
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { uniwind } from "uniwind/vite";
import { defineConfig } from "vite";
import { svgWebStubs } from "@mdxserve/web/scripts/svg-web-stubs";

/** Uniwind takes its files relative to the working directory. */
const fromHere = (file: string) =>
	path.relative(process.cwd(), fileURLToPath(new URL(file, import.meta.url)));

/**
 * The site renders the reader's own components, so it builds them as the web client does
 * (apps/web/vite.config.ts): a shared component's `Name.web.tsx` replaces its `Name.tsx`, and
 * Uniwind renders React Native primitives through react-native-web.
 */
const EXTENSIONS = [
	".web.tsx",
	".web.ts",
	".web.js",
	".mjs",
	".js",
	".mts",
	".ts",
	".jsx",
	".tsx",
	".json",
];

// The site is a static single-page app. Every route is served by index.html, so
// the dev server and `vite preview` fall back to it for unknown paths (appType "spa").
export default defineConfig({
	appType: "spa",
	plugins: [
		react(),
		tailwindcss(),
		uniwind({
			cssEntryFile: fromHere("src/styles/index.css"),
			dtsFile: fromHere("src/uniwind-types.d.ts"),
		}),
		svgWebStubs(EXTENSIONS),
	],
	resolve: {
		// One React for every workspace (yarn.config.cjs): never bundle a second copy.
		dedupe: ["react", "react-dom"],
		extensions: EXTENSIONS,
	},
	build: {
		outDir: "dist",
		emptyOutDir: true,
		// Mermaid and the code highlighter are dynamic imports and stay lazy chunks.
		chunkSizeWarningLimit: 1536,
	},
});
