import tailwindcss from "@tailwindcss/vite";
import type { StorybookConfig } from "@storybook/react-vite";

/** The store frames: one story per Google Play image (src/Shots.stories.tsx). */
const config: StorybookConfig = {
	stories: ["../src/**/*.stories.tsx"],
	framework: { name: "@storybook/react-vite", options: {} },
	core: { disableTelemetry: true },
	// Tailwind compiles store.css: the design tokens' `@variant` blocks need it.
	viteFinal: (viteConfig) => ({
		...viteConfig,
		plugins: [...(viteConfig.plugins ?? []), tailwindcss()],
	}),
};

export default config;
