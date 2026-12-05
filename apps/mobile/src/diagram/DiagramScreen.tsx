import { router, Stack } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useResolveClassNames } from "uniwind";
import type { FlowDirection } from "@mdxserve/shared/mermaid-direction";
import { Text, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { DIRECTION_LABEL, DIRECTIONS } from "./DiagramActions";
import { DiagramNotice } from "./DiagramNotice";
import { useDiagramView, useDiagramViews, type DiagramView } from "./diagram-views";
import {
	DiagramWebView,
	FITTED,
	type DiagramWebViewHandle,
	type DiagramZoom,
} from "./DiagramWebView";
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from "./render-call";
import { diagramRequestKey } from "./state";
import { useDiagramTheme } from "./theme";
import { toolbarIcon, useToolbarColours } from "../toolbar";

type ViewerState = { kind: "loading" } | { kind: "drawn" } | { kind: "failed"; message: string };

/** The icon for each layout: the arrow the inline layout control draws. */
const DIRECTION_ICON = {
	TB: toolbarIcon("arrow.down", "arrow-down"),
	BT: toolbarIcon("arrow.up", "arrow-up"),
	LR: toolbarIcon("arrow.right", "arrow-right"),
	RL: toolbarIcon("arrow.left", "arrow-left"),
} satisfies Record<FlowDirection, unknown>;

function close() {
	if (router.canGoBack()) router.back();
}

/** The screen's title for VoiceOver only: the bar shows no text, so it stays as short as it can. */
function SilentTitle({ children }: { children: string }) {
	return <View accessible={true} accessibilityRole="header" accessibilityLabel={children} />;
}

/**
 * A diagram's full screen view (app/diagram.tsx), presented over the tabs: the diagram in the
 * whole content area, pinch to zoom from a fifth of fitted to 10× and drag to move it past its
 * edges, and every control a native bar item with a plain SF Symbol (iOS moves only symbol items into the
 * vertical bar; an image item stays across the top): zoom in,
 * reset, zoom out, the flowchart's layout and Done. On a folded iPhone Duo iOS moves
 * those items into its vertical bar beside the content; in a wide window, or on an iPhone,
 * they sit in the top bar. The three zoom items share one background; the layout and Done
 * each have their own. Five items at most, so they fit across an iPhone's top bar too.
 *
 * The bar stays opaque: react-native-screens lets iOS 27 minimise a translucent bar, and a
 * minimised bar draws its items as buttons over the content instead of in the vertical bar.
 * It has no title text and the diagram's own background, so it reads as part of the canvas,
 * and the diagram starts below it.
 */
export function DiagramScreen({ viewKey }: { viewKey: string }) {
	const views = useDiagramViews();
	const view = useDiagramView(viewKey);
	const toolbarColours = useToolbarColours("bg-diagram-bg");
	useEffect(() => () => views.close(viewKey), [views, viewKey]);
	if (!view) {
		return (
			<View className="flex-1 items-center justify-center bg-diagram-bg p-8">
				<Stack.Screen options={{ title: "Diagram" }} />
				<Stack.Toolbar placement="right" {...toolbarColours}>
					<Stack.Toolbar.Button
						icon={toolbarIcon("xmark", "x")}
						accessibilityLabel="Done"
						onPress={close}
					/>
				</Stack.Toolbar>
				<Text className="text-center font-sans text-[length:var(--size-sm)] text-text-muted">
					This diagram is no longer open.
				</Text>
			</View>
		);
	}
	return <OpenDiagram view={view} />;
}

function OpenDiagram({ view }: { view: DiagramView }) {
	const themeVariables = useDiagramTheme();
	const request = {
		key: diagramRequestKey(view.source, themeVariables),
		source: view.source,
		themeVariables,
	};
	const [state, setState] = useState<ViewerState>({ kind: "loading" });
	const [zoomState, setZoomState] = useState<DiagramZoom>(FITTED);
	const webviewRef = useRef<DiagramWebViewHandle>(null);
	const drawn = state.kind === "drawn";
	const barColour = useResolveClassNames("bg-diagram-bg").backgroundColor;
	const toolbarColours = useToolbarColours("bg-diagram-bg");
	const title = view.node.title ?? "Diagram";
	const { authored, direction } = view;
	const zoom = (factor: number | null) =>
		webviewRef.current?.zoom(factor === null ? { kind: "reset" } : { kind: "zoom", factor });

	const layoutActions =
		authored !== null && direction !== null
			? DIRECTIONS.map((option) => (
					<Stack.Toolbar.MenuAction
						key={option}
						isOn={option === direction}
						onPress={() => view.chooseDirection(option)}
					>
						{option === authored
							? `${DIRECTION_LABEL[option]} (as written)`
							: DIRECTION_LABEL[option]}
					</Stack.Toolbar.MenuAction>
				))
			: null;

	return (
		<View className="flex-1 bg-diagram-bg">
			<Stack.Screen
				options={{
					title,
					headerTitle: SilentTitle,
					headerShadowVisible: false,
					headerStyle: {
						backgroundColor: typeof barColour === "string" ? barColour : undefined,
					},
				}}
			/>
			<Stack.Toolbar placement="right" {...toolbarColours}>
				<Stack.Toolbar.Button
					icon={toolbarIcon("plus", "plus")}
					accessibilityLabel="Zoom in"
					disabled={!drawn || zoomState.scale >= MAX_ZOOM}
					onPress={() => zoom(ZOOM_STEP)}
				/>
				<Stack.Toolbar.Button
					icon={toolbarIcon("viewfinder", "scan")}
					accessibilityLabel="Reset view"
					disabled={!drawn || zoomState.fitted}
					onPress={() => zoom(null)}
				/>
				<Stack.Toolbar.Button
					icon={toolbarIcon("minus", "minus")}
					accessibilityLabel="Zoom out"
					disabled={!drawn || zoomState.scale <= MIN_ZOOM}
					onPress={() => zoom(1 / ZOOM_STEP)}
				/>
				{/* The toolbar takes its items as direct children: no fragments. */}
				{layoutActions && direction !== null ? (
					<Stack.Toolbar.Menu
						icon={DIRECTION_ICON[direction]}
						separateBackground={true}
						accessibilityLabel={`Layout: ${DIRECTION_LABEL[direction]}`}
						title="Layout"
					>
						{layoutActions}
					</Stack.Toolbar.Menu>
				) : null}
				<Stack.Toolbar.Button
					icon={toolbarIcon("xmark", "x")}
					accessibilityLabel="Done"
					separateBackground={true}
					onPress={close}
				/>
			</Stack.Toolbar>
			{/* A safe area provider of the screen's own reports the insets of this very view: the
			    bar where it overlaps it, the vertical bar and the home indicator. */}
			<SafeAreaProvider style={{ flex: 1 }}>
				<DiagramArea>
					{state.kind === "failed" ? (
						<DiagramNotice heading="Mermaid could not render this diagram" monospace={true}>
							{state.message}
						</DiagramNotice>
					) : null}
					{state.kind === "loading" ? (
						<Text className="px-4 py-8 text-center font-sans text-[length:var(--size-sm)] text-text-subtle">
							Rendering diagram…
						</Text>
					) : null}
					<View testID="diagram-screen-area" className={drawn ? "flex-1" : "h-0 opacity-0"}>
						<DiagramWebView
							ref={webviewRef}
							request={request}
							onZoom={setZoomState}
							onRendered={(key) => {
								if (key === request.key) setState({ kind: "drawn" });
							}}
							onError={(key, message) => {
								if (key === request.key) setState({ kind: "failed", message });
							}}
						/>
					</View>
				</DiagramArea>
			</SafeAreaProvider>
		</View>
	);
}

/**
 * The diagram's area, padded by what overlaps it, measured rather than assumed. On iOS 26 and
 * later react-native-screens lays this screen out under its opaque bar, and the bar's height
 * depends on the window and on where iOS puts the status and navigation items, so a header
 * height worked out in JavaScript left the bar over the top of the diagram on an unfolded Duo.
 * The provider around this view reads the view's own safe area from UIKit, which counts the bar
 * exactly as far as it covers the view, and nothing when something else already insets it.
 */
function DiagramArea({ children }: { children: ReactNode }) {
	const insets = useSafeAreaInsets();
	return (
		<View
			testID="diagram-screen-body"
			className="flex-1"
			style={{
				paddingTop: insets.top,
				paddingLeft: insets.left,
				paddingRight: insets.right,
				paddingBottom: insets.bottom,
			}}
		>
			{children}
		</View>
	);
}
