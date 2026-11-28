// expo-router draws a Link's context menu (`Link.Menu`) with native views that exist only on a
// device; under jest it would render nothing, row included. This stand-in renders the link and
// its menu as plain Views: the menu's items are Views labelled with their titles (testID
// "link-menu-action") that carry their `destructive` and `disabled` props, and pressing one
// (`fireEvent(item, "selected")`) calls its `onSelected`, as choosing it on a device does.
// The path is built inside the call, since `jest.mock` is hoisted above the file's statements.
jest.mock(
	require("node:path").join(
		require("node:path").dirname(require.resolve("expo-router/package.json")),
		"build/link/preview/native.js",
	),
	() => {
		const React = require("react");
		const { View } = require("react-native");
		const actual = jest.requireActual("expo-router/build/link/preview/native");
		return {
			...actual,
			NativeLinkPreview: ({ children }) => React.createElement(View, null, children),
			NativeLinkPreviewAction: ({ title, children, onSelected, destructive, disabled }) =>
				React.createElement(
					View,
					{
						testID: children ? "link-menu" : "link-menu-action",
						accessibilityLabel: title || undefined,
						destructive,
						disabled,
						onSelected,
					},
					children,
				),
		};
	},
);
