/** Component tests: jest-expo renders React Native components outside a device. */
const path = require("node:path");
const { transformIgnorePatterns } = require("jest-expo/jest-preset");

module.exports = {
	preset: "jest-expo",
	// A test renders the whole app (tabs, stacks, the compiled stylesheet); on a busy machine one
	// can pass five seconds without anything being wrong.
	testTimeout: 20_000,
	roots: ["<rootDir>/tests"],
	// jest-expo's list, plus Uniwind, which React Native loads from its TypeScript source, and
	// FlashList, which ships ES modules only.
	transformIgnorePatterns: [
		transformIgnorePatterns[0].replace("(?!(", "(?!(uniwind|@shopify/flash-list|"),
		...transformIgnorePatterns.slice(1),
	],
	// Components render with the app's real stylesheet, compiled by Uniwind as Metro would,
	// and `react-native` resolves to Uniwind's components as it does under Metro.
	setupFiles: [
		"<rootDir>/tests/setup/expo-network.js",
		"<rootDir>/tests/setup/expo-secure-store.js",
		"<rootDir>/tests/setup/live-update.js",
		"<rootDir>/tests/setup/expo-asset.js",
		"<rootDir>/tests/setup/link-menu.js",
		// FlashList measures its window and rows natively; its own stand-in gives them sizes.
		"@shopify/flash-list/jestSetup",
	],
	globalSetup: "<rootDir>/tests/stylesheet/global-setup.js",
	resolver: "<rootDir>/tests/stylesheet/resolver.js",
	moduleNameMapper: {
		// The device keeps the server list in AsyncStorage, whose native module jest has not got;
		// the package ships an in-memory stand-in.
		"^@react-native-async-storage/async-storage$":
			"@react-native-async-storage/async-storage/jest/async-storage-mock",
		"\\.css$": require("./tests/stylesheet/compile.js").stylesheetOutputPath,
		// The WebView's native view does not exist under jest; the stand-in records its calls.
		"^react-native-webview$": "<rootDir>/tests/setup/webview.js",
		// An HTML asset (the diagram page) is an asset id, as under Metro.
		"\\.html$": "<rootDir>/tests/setup/html-asset.js",
		// React Native resolves lucide's ES module build, which jest cannot load; its CommonJS
		// build sits beside it.
		"^lucide-react-native/icons$": `${path.dirname(require.resolve("lucide-react-native"))}/icons/index.js`,
	},
};
