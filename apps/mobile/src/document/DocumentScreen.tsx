import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { sessionHeadersFor } from "./asset-headers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import {
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ComponentProps,
	type ReactNode,
	type RefObject,
} from "react";
import {
	AccessibilityInfo,
	ActivityIndicator,
	Alert,
	KeyboardAvoidingView,
	Linking,
	findNodeHandle,
	Pressable,
	RefreshControl,
	ScrollView,
	useWindowDimensions,
	View,
	type HostInstance,
} from "react-native";
import Animated, {
	runOnJS,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import {
	indexDocument,
	resolveFragment,
	type DocumentIndex,
	type TabStep,
} from "@mdxserve/client/document/document-index";
import type { DocumentTree, TreeNode } from "@mdxserve/client/document/tree-types";
import Card from "@mdxserve/ui/builtins/Card";
import Screenshot from "@mdxserve/ui/builtins/Screenshot";
import { CommentHighlightsContext } from "@mdxserve/ui/document/comment-highlights";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { SectionHeading } from "@mdxserve/ui/document/elements";
import {
	DocumentEnvironmentProvider,
	useDocumentEnvironment,
	type DocumentEnvironment,
} from "@mdxserve/ui/document/environment";
import {
	BlockChildren,
	FOOTNOTES_ID,
	FootnoteContext,
	NodeList,
	type FootnoteInfo,
} from "@mdxserve/ui/document/nodes";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Heading, Text } from "@mdxserve/ui/primitives/Text";
import { DURATIONS } from "@mdxserve/ui/tokens/springs";
import { CommentsColumn } from "../comments/CommentsPanel";
import { ColumnWidthContext } from "./column-width";
import { commentsKey, useCommentActions, useDocThreads } from "../comments/data";
import { hasUnsavedComment, useReportUnsavedComment } from "../comments/unsaved";
import { useCommentsModel, type CommentsStore } from "../comments/model";
import { PANEL_WIDTH, panelPlacement } from "../comments/placement";
import { RowMarker } from "../comments/RowMarker";
import { useCommentsViews, type CommentsView } from "../comments/sheet";
import { appDocumentEnvironment } from "../document-environment";
import { CONTENT_UNDER_BAR } from "../header";
import { useToolbarColours } from "../toolbar";
import {
	ApiExplorerBlock,
	ApiExplorerHostContext,
	isApiExplorerQueryOf,
	type ApiExplorerHost,
} from "./ApiExplorerBlock";
import { baseName, pathFromSegments, pathSegments } from "../library/paths";
import { deviceStorage } from "../servers/device-storage";
import { liveUpdatesFor } from "../servers/live-update";
import { assetUrlOn } from "../servers/transport";
import { isSampleServer } from "../sample-server/identity";
import { serverBlockStorage } from "./table-storage";
import { ServerName } from "../servers/ServerName";
import { useBranchInBar, useRootBranch } from "../library/root-branch";
import { NeedsPairing } from "../servers/NeedsPairing";
import {
	NeedsPairingError,
	UnreachableServerError,
	useServerQueryOptions,
} from "../servers/server-query";
import { useImageToken } from "../servers/use-session";
import { useServers } from "../servers/ServersProvider";
import { displayName, type SavedServer } from "../servers/store";
import { TREE_SCHEMA_VERSION } from "../servers/tree-schema";
import { useConnection } from "../servers/use-connection";
import { usePullToRefresh } from "../pull-to-refresh";
import {
	DocumentSelectionContext,
	selectableBlock,
	type DocumentSelection,
} from "../selection/SelectableBlock";
import { SubjectScrollContext, type KeepAbove } from "../action-sheet/action-sheet";
import { CellMenu } from "../table-menu/CellMenu";
import { useSideInsets } from "../side-insets";
import { resolveLink } from "./links";
import { documentRows, rowType, type DocumentRow } from "./rows";
import { createTabSelection, TabSelectionContext } from "./tab-selection";
import { DocumentTaskBox, TaskTogglesProvider, useTaskToggles } from "./task-toggles";
import { holdsSession } from "../servers/pairing-kind";
import { tocLines, useContentsViews } from "./contents";
import { ACTIONS_CLEARANCE, ACTIONS_IN_HEADER, DocumentActions } from "./DocumentActions";
import { commentsLabel } from "./document-actions";

/** The Library tab's route for a document; another tab's stack passes its own. */
const LIBRARY_DOCUMENT_ROUTE = "/s/[serverId]/doc/[...path]";

/** The `getDocument` result, as the server sends it. */
interface DocumentResult {
	document: DocumentTree;
	version: string;
}

/** The `getAsset` URL of a file in the server's roots. */
function fileUrl(origin: string, path: string): string {
	return `${origin}/__mdxserve/getAsset?path=${encodeURIComponent(path)}`;
}

/** The `getDocument` errors that no retry will change while the file stays as it is. */
const TERMINAL_CODES = new Set(["NOT_FOUND", "PAYLOAD_TOO_LARGE"]);

function codeOf(error: unknown): string | undefined {
	const data = (error as { data?: { code?: unknown } } | null)?.data;
	return typeof data?.code === "string" ? data.code : undefined;
}

/**
 * A document on one server (R2 to R7), for any tab's stack: its route passes `serverId`, the
 * `[...path]` segments and, optionally, `node`, a tree node id or URL fragment to reveal on
 * open (a heading link from another document, a search result). `documentRoute` is the
 * pathname links to other documents open at, so they stay in the same tab.
 */
export function DocumentScreen({
	documentRoute = LIBRARY_DOCUMENT_ROUTE,
}: {
	documentRoute?: string;
}) {
	const { serverId, path, node } = useLocalSearchParams<{
		serverId: string;
		path: string[];
		node?: string;
	}>();
	const server = useServers().servers.find((candidate) => candidate.id === serverId);
	const file = pathFromSegments(path);
	if (!server) {
		return (
			<StateView title={baseName(file)} server={undefined}>
				<Text tone="muted">This server is no longer in the list.</Text>
			</StateView>
		);
	}
	return (
		<DocumentReader
			key={`${server.id}:${file}`}
			server={server}
			path={file}
			target={typeof node === "string" && node !== "" ? node : undefined}
			documentRoute={documentRoute}
		/>
	);
}

/** The header every state of the screen shows: the server's name at the trailing edge. */
function Header({
	title,
	server,
	onContents,
	comments,
}: {
	title: string;
	server: SavedServer | undefined;
	onContents?: () => void;
	/** The Comments item: how many threads are open, and what pressing it does. */
	comments?: { open: number; onPress: () => void };
}) {
	// The root's branch beside the server's name, when the window is wide enough for it.
	const { path } = useLocalSearchParams<{ path: string[] }>();
	const branch = useRootBranch(server, pathFromSegments(path));
	const branchInBar = useBranchInBar();
	const toolbarColours = useToolbarColours();
	return (
		<>
			<Stack.Screen options={{ title }} />
			<Stack.Toolbar placement="right" {...toolbarColours}>
				{/* iOS only (ACTIONS_IN_HEADER), so SF Symbols: Android's are the floating menu. */}
				{comments && ACTIONS_IN_HEADER ? (
					<Stack.Toolbar.Button
						icon="text.bubble"
						accessibilityLabel={commentsLabel(comments.open)}
						onPress={comments.onPress}
					/>
				) : null}
				{onContents && ACTIONS_IN_HEADER ? (
					<Stack.Toolbar.Button
						icon="list.bullet"
						accessibilityLabel="Table of contents"
						onPress={onContents}
					/>
				) : null}
				{server ? (
					<Stack.Toolbar.View hidesSharedBackground={true}>
						<ServerName name={displayName(server)} branch={branchInBar ? branch : undefined} />
					</Stack.Toolbar.View>
				) : null}
			</Stack.Toolbar>
		</>
	);
}

/** The document's gutter from the comments column beside it, in place of the window's. */
const COLUMN_GUTTER = 16;

/**
 * The comments column's slide, in and out: softer and slower than `SPRINGS.glide`, because the
 * column is as tall as the window. Critically damped, so it settles without overshoot.
 */
const COLUMN_SPRING = { stiffness: 120, damping: 22, mass: 1 };

/**
 * The comments column, drawn over the trailing edge of the document's area. It slides on a
 * spring of its own (a fade with Reduce Motion) and stays mounted until it has slid away, so
 * nothing else's layout or animation is tied to it.
 */
function CommentsDock({ open, children }: { open: boolean; children: ReactNode }) {
	const reducedMotion = useReducedMotion();
	const [shown, setShown] = useState(open);
	const progress = useSharedValue(0);
	useEffect(() => {
		if (open) setShown(true);
		const settled = (finished?: boolean) => {
			"worklet";
			if (finished && !open) runOnJS(setShown)(false);
		};
		progress.value = reducedMotion
			? withTiming(open ? 1 : 0, { duration: DURATIONS.base }, settled)
			: withSpring(open ? 1 : 0, COLUMN_SPRING, settled);
	}, [open, reducedMotion, progress]);
	const motion = useAnimatedStyle(() =>
		reducedMotion
			? { opacity: progress.value }
			: { transform: [{ translateX: (1 - progress.value) * PANEL_WIDTH }] },
	);
	if (!open && !shown) return null;
	return (
		<Animated.View
			style={[{ position: "absolute", top: 0, right: 0, bottom: 0, width: PANEL_WIDTH }, motion]}
			testID="comments-dock"
		>
			{children}
		</Animated.View>
	);
}

/** The space above the document's first line, below the bar. */
const DOCUMENT_TOP_PADDING = 8;
/** Room under the document's last line, and under the floating button where there is one. */
const DOCUMENT_BOTTOM_PADDING = 32 + ACTIONS_CLEARANCE;

/**
 * Keeps `target` at the bar's height, for scrolling a row below the bar. A component of its own
 * so the height changing as the bar minimizes redraws only this, not the document.
 */
function HeaderHeightInto({ target }: { target: RefObject<number> }) {
	target.current = useHeaderHeight();
	return null;
}

/** A screen that is not the document: loading, an error, or a server that cannot be read. */
function StateView({
	title,
	server,
	refreshing = false,
	onRefresh,
	children,
}: {
	title: string;
	server: SavedServer | undefined;
	refreshing?: boolean;
	onRefresh?: () => void;
	children: ReactNode;
}) {
	const sideInsets = useSideInsets();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[sideInsets, { gap: 8, paddingVertical: 16 }]}
			refreshControl={
				onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
			}
			testID="document-state"
		>
			<Header title={title} server={server} />
			{children}
		</ScrollView>
	);
}

/**
 * A card whose link goes where a Markdown link goes: through the screen's link handler. A linked
 * card is pressed as a whole, so its text is not selectable text, which would take the press.
 */
function DocumentCard({ href, ...props }: ComponentProps<typeof Card>) {
	const { openLink } = useDocumentEnvironment();
	const card = (
		<Card {...props} href={href} onPress={href && openLink ? () => openLink(href) : undefined} />
	);
	return href ? (
		<SelectableBlockContext value={null}>
			<CellMenuContext value={null}>{card}</CellMenuContext>
		</SelectableBlockContext>
	) : (
		card
	);
}

/** A screenshot whose file loads from the server, as a Markdown image does. */
function DocumentScreenshot(props: ComponentProps<typeof Screenshot>) {
	const { assetUrl, assetHeaders } = useDocumentEnvironment();
	const src = assetUrl(props.src);
	return <Screenshot {...props} src={src} headers={assetHeaders?.(src)} />;
}

const SCREEN_COMPONENTS = {
	...appDocumentEnvironment.components,
	Card: DocumentCard,
	Screenshot: DocumentScreenshot,
	ApiExplorer: ApiExplorerBlock,
};

/** One row of the document: its nodes, drawn by the shared renderers, and its comment marker. */
const RowView = memo(function RowView({
	nodes,
	row,
	store,
}: {
	nodes: readonly TreeNode[];
	row: number;
	store: CommentsStore;
}) {
	return (
		<View>
			{/* A row is one block, or a line of phrasing elements drawn as one line of text. */}
			<BlockChildren nodes={nodes} />
			<RowMarker store={store} row={row} />
		</View>
	);
});

/** The footnotes, numbered in the order their first reference appears, after the document. */
const Footnotes = memo(function Footnotes({ index }: { index: DocumentIndex }) {
	return (
		<View className="mt-6 border-t border-border-subtle pt-2">
			<SectionHeading level={2} id={FOOTNOTES_ID}>
				Footnotes
			</SectionHeading>
			{index.footnotes.map((definition) => (
				<View key={definition.label} className="flex-row gap-2">
					<Text size="sm" tone="muted" className="min-w-6 pt-2 text-right">
						{`${index.footnoteNumbers.get(definition.label) ?? ""}.`}
					</Text>
					<View className="min-w-0 flex-1">
						<NodeList nodes={definition.children} />
					</View>
				</View>
			))}
		</View>
	);
});

type ListItem = { kind: "row"; row: DocumentRow } | { kind: "footnotes" };

function DocumentReader({
	server,
	path,
	target,
	documentRoute,
}: {
	server: SavedServer;
	path: string;
	target: string | undefined;
	documentRoute: string;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const serverQuery = useServerQueryOptions();
	const sideInsets = useSideInsets();
	const connection = useConnection(server);
	const origin = connection.data?.kind === "reachable" ? connection.data.origin : undefined;
	const imageToken = useImageToken(server, origin);
	const query = useQuery({
		// Highlighting is asked for outside the query key, which stays the one every
		// invalidation names. A server older than highlighting ignores the flag.
		...serverQuery(server, "getDocument", { path }, (client, input) =>
			client.getDocument.query({ ...input, highlight: true }),
		),
		// A change on disk arrives over the live update socket, which refetches it.
		staleTime: Infinity,
	});
	const data = query.data as DocumentResult | undefined;
	const tree = data?.document;
	const title = tree?.metadata.title ?? baseName(path);

	// Live updates (R4): the server's socket, joined to this document while the screen is in
	// front. A refetch keeps every unchanged subtree's object, so only what changed redraws and
	// the list keeps its place.
	const liveUpdates = useMemo(
		() => (origin === undefined ? null : liveUpdatesFor(server, origin, queryClient)),
		// liveUpdatesFor keeps one socket per server and address, so a new server object reuses it.
		[origin, server, queryClient],
	);
	// The listener comes first: joining a document this socket joined before signals "stale" at
	// once, and that signal is what fetches the edits made while the screen was closed. The
	// document stays in its room while its Comments sheet is open, since it is still on screen
	// (and usable) behind the sheet; the sheet opens before the screen loses focus, so the room
	// is not left and joined again.
	const focused = useIsFocused();
	const [sheetKey, setSheetKey] = useState<string | null>(null);
	const live = focused || sheetKey !== null;
	useEffect(() => {
		if (!liveUpdates || !live) return;
		const unsubscribe = liveUpdates.onDocChanged((changed) => {
			if (changed !== path) return;
			void queryClient.invalidateQueries({ queryKey: [server.id, "getDocument", { path }] });
			// The server also signals a document when a spec one of its API explorers names changes.
			void queryClient.invalidateQueries({
				predicate: (cached) => isApiExplorerQueryOf(server.id, path)(cached.queryKey),
			});
			// A comment written anywhere is a change to the file (KA12).
			void queryClient.invalidateQueries({ queryKey: commentsKey(server.id, path) });
		});
		liveUpdates.joinDocument(path);
		return () => {
			liveUpdates.leaveDocument(path);
			unsubscribe();
		};
	}, [liveUpdates, live, path, server.id, queryClient]);

	const index = useMemo(() => (tree ? indexDocument(tree) : null), [tree]);
	const rows = useMemo(() => (tree ? documentRows(tree) : null), [tree]);
	const footnotes = useMemo<FootnoteInfo | null>(
		() =>
			index
				? {
						numbers: index.footnoteNumbers,
						counts: index.footnoteReferenceCounts,
						occurrences: index.footnoteOccurrences,
						references: index.footnoteReferences,
					}
				: null,
		[index],
	);
	const items = useMemo<ListItem[]>(() => {
		if (!rows) return [];
		const list: ListItem[] = rows.rows.map((row) => ({ kind: "row", row }));
		if (index && index.footnotes.length > 0) list.push({ kind: "footnotes" });
		return list;
	}, [rows, index]);
	const lines = useMemo(() => {
		if (!tree) return [];
		const toc = tocLines(tree.toc, index?.sectionLevels ?? new Map());
		if (index && index.footnotes.length > 0)
			toc.push({ id: FOOTNOTES_ID, label: "Footnotes", depth: 0, kind: "heading", level: 2 });
		return toc;
	}, [tree, index]);

	const [tabSelection] = useState(createTabSelection);
	const listRef = useRef<FlashListRef<ListItem>>(null);
	const toggles = useTaskToggles({ server, path, document: tree, version: data?.version });

	/** The id a link's fragment or the route's `node` names, or null when the document has none. */
	const resolve = useCallback(
		(fragment: string): string | null => {
			if (!tree || !index || !rows) return null;
			if (fragment === FOOTNOTES_ID) return fragment;
			if (rows.rowOf.has(fragment) || index.tabSteps.has(fragment)) return fragment;
			return resolveFragment(fragment, index, tree.toc);
		},
		[tree, index, rows],
	);

	/** The list item a node is drawn in; the footnotes for their heading. */
	const itemOf = useCallback(
		(id: string): number | undefined => {
			if (!rows) return undefined;
			if (id === FOOTNOTES_ID)
				return index && index.footnotes.length > 0 ? rows.rows.length : undefined;
			const row = rows.rowOf.get(id);
			return row === undefined ? undefined : Math.min(row, Math.max(rows.rows.length - 1, 0));
		},
		[rows, index],
	);

	const headerHeight = useRef(0);
	const reducedMotion = useReducedMotion();

	/**
	 * Show node `id`: select every tab on the way to it, outermost first, then scroll its row to
	 * the top, as `revealNode` does on the web. A node inside a block (a heading in a tab) brings
	 * that block's top into view. The top is below the translucent bar the list runs under, with
	 * the gap the document's first line has there.
	 */
	const revealRow = useCallback(
		(item: number, tabSteps: readonly TabStep[]) => {
			for (const step of tabSteps) tabSelection.select(step.tabsId, step.value);
			// Once the selected tab has redrawn, so its row is measured with the tab it now shows.
			requestAnimationFrame(() => {
				void listRef.current?.scrollToIndex({
					index: item,
					animated: true,
					viewPosition: 0,
					// FlashList adds this to the row's offset, so a negative one stops the row lower.
					// Where the list does not run under the bar (Android), only the gap is left.
					viewOffset: -((CONTENT_UNDER_BAR ? headerHeight.current : 0) + DOCUMENT_TOP_PADDING),
				});
			});
		},
		[tabSelection],
	);
	const reveal = useCallback(
		(id: string): boolean => {
			const item = itemOf(id);
			if (item === undefined) return false;
			revealRow(item, index?.tabSteps.get(id) ?? []);
			return true;
		},
		[itemOf, index, revealRow],
	);

	/**
	 * An API explorer's operation or type row, revealed from its Release notes or Compatibility
	 * chart (S53), a type's "Used by" chip or a type's name (TS26, TS28): the list scrolls by as
	 * much as puts the row's top below the bar, with the gap the document's first line has there,
	 * and VoiceOver moves to it. The row is in the block being read, so it is on screen and
	 * measured.
	 */
	const revealExplorerRow = useCallback(
		(row: unknown) => {
			const element = row as {
				measureInWindow(callback: (x: number, y: number) => void): void;
			} | null;
			if (!element) return;
			// Once the opened operation has been laid out.
			requestAnimationFrame(() => {
				element.measureInWindow((_x, y) => {
					const list = listRef.current;
					if (!list) return;
					const offset =
						list.getAbsoluteLastScrollOffset() + y - (headerHeight.current + DOCUMENT_TOP_PADDING);
					list.scrollToOffset({ offset, animated: !reducedMotion });
					const node = findNodeHandle(element as never);
					if (typeof node === "number") AccessibilityInfo.setAccessibilityFocus(node);
				});
			});
		},
		[reducedMotion],
	);
	/**
	 * A table cell's list moves the cell clear of it (`SubjectScrollContext`): the list scrolls down
	 * by as much as puts the span's bottom above `limit`, but never so far that its top goes above
	 * the document's top edge, nor past the end of the document. A cell it cannot move (already as
	 * high as it may go, or the document at its end) is left where it is, and no scroll is asked.
	 */
	const pane = useRef<HostInstance>(null);
	const keepAbove = useCallback<KeepAbove>((span, limit, animated) => {
		const list = listRef.current;
		const paneTop = pane.current?.getBoundingClientRect().y;
		if (!list || paneTop === undefined) return false;
		const top = paneTop + (CONTENT_UNDER_BAR ? headerHeight.current : 0);
		const offset = list.getAbsoluteLastScrollOffset();
		// The list's content is its first item's offset, its items and the bottom padding.
		const end =
			list.getFirstItemOffset() +
			list.getChildContainerDimensions().height +
			DOCUMENT_BOTTOM_PADDING -
			list.getWindowSize().height;
		const by = Math.min(span.bottom - limit, span.top - top, end - offset);
		// Less than a point would not move the cell enough to be seen to come to rest.
		if (by < 1) return false;
		list.scrollToOffset({ offset: offset + by, animated });
		return true;
	}, []);
	const explorerHost = useMemo<ApiExplorerHost>(
		() => ({ server, reveal: revealExplorerRow }),
		[server, revealExplorerRow],
	);

	const comments = useDocThreads(server, path);
	const model = useCommentsModel({
		tree,
		rows,
		threads: comments.data?.threads ?? NO_THREADS,
		revealRow,
	});
	useReportUnsavedComment(hasUnsavedComment(model));
	const commentActions = useCommentActions(server, path);
	const window = useWindowDimensions();
	const placement = panelPlacement(window);
	const [measuredArea, setMeasuredArea] = useState<number | null>(null);

	const threads = comments.data?.threads ?? NO_THREADS;
	// A restricted server's reader sees the threads a document has and has no way to add one.
	const commentsAvailable = server.permissions !== "restricted" || threads.length > 0;
	const panelOpen = model.open && commentsAvailable;
	const commentsFailure =
		comments.isError && !comments.data
			? comments.error instanceof Error
				? comments.error.message
				: "Something went wrong."
			: null;

	// In a narrow window the comments are a sheet over the document (app/comments.tsx). It reads
	// the open view, kept current here on every render; when it goes, the panel is closed. A
	// document with no threads opens it short.
	const commentsViews = useCommentsViews();
	const { setOpen: setCommentsOpen } = model;
	const refetchThreads = comments.refetch;
	const sheetView: CommentsView = {
		model,
		actions: server.permissions === "restricted" ? null : commentActions,
		loading: comments.isPending,
		failure: commentsFailure,
		onRetry: () => void refetchThreads(),
		onClosed: () => {
			setSheetKey(null);
			setCommentsOpen(false);
		},
		// A new thread being written opens the sheet at half height, room for its field.
		empty: threads.length === 0 && model.draft === null,
	};
	const latestSheetView = useRef(sheetView);
	latestSheetView.current = sheetView;
	useEffect(() => {
		if (sheetKey !== null) commentsViews.update(sheetKey, latestSheetView.current);
	});
	useEffect(() => {
		// Only the document in front presents its sheet: one left behind in its tab's stack (a link
		// followed with its column open) must not cover the one being read when the window narrows.
		if (placement !== "sheet" || !panelOpen || sheetKey !== null || !focused) return;
		const key = commentsViews.open(latestSheetView.current);
		setSheetKey(key);
		router.push({ pathname: "/comments", params: { view: key } });
	}, [placement, panelOpen, sheetKey, focused, commentsViews, router]);
	useEffect(
		() => () => {
			if (sheetKey !== null) commentsViews.close(sheetKey);
		},
		[commentsViews, sheetKey],
	);

	// The route's `node`, revealed once the document is first on screen.
	const revealedTarget = useRef(false);
	useEffect(() => {
		if (target === undefined || revealedTarget.current || !rows) return;
		revealedTarget.current = true;
		const id = resolve(target);
		if (id !== null) reveal(id);
	}, [target, rows, resolve, reveal]);

	// The latest of each, for the environment, which stays one object while the server's address
	// stays the same, so a refetch does not redraw every node.
	const latest = useRef({ reveal, resolve });
	latest.current = { reveal, resolve };

	// The Contents sheet (app/contents.tsx) reads the lines from the open view, kept current when
	// the document's data changes under it (a refetch landing). The screen leaves the live update
	// room while the sheet covers it and catches up when it is back in front. A line goes through
	// the latest index, so an id the document no longer has reveals nothing.
	const contentsViews = useContentsViews();
	const [contentsKey, setContentsKey] = useState<string | null>(null);
	const choose = useCallback((id: string) => void latest.current.reveal(id), []);
	useEffect(() => {
		if (contentsKey !== null) contentsViews.update(contentsKey, { lines, choose });
	}, [contentsViews, contentsKey, lines, choose]);
	useEffect(
		() => () => {
			if (contentsKey !== null) contentsViews.close(contentsKey);
		},
		[contentsViews, contentsKey],
	);
	const openContents = () => {
		const key = contentsViews.open({ lines, choose });
		setContentsKey(key);
		router.push({ pathname: "/contents", params: { view: key } });
	};

	const sample = isSampleServer(server);
	const pairs = holdsSession(server);
	const environment = useMemo<DocumentEnvironment>(() => {
		function openLink(href: string) {
			const link = resolveLink(href, path);
			const current = latest.current;
			switch (link.kind) {
				case "here": {
					const id = current.resolve(link.fragment);
					if (id !== null) current.reveal(id);
					return;
				}
				case "document":
					router.push({
						pathname: documentRoute as never,
						params: {
							serverId: server.id,
							path: pathSegments(link.path),
							...(link.fragment === "" ? {} : { node: link.fragment }),
						},
					});
					return;
				case "folder":
					router.push({
						pathname: "/s/[serverId]/browse/[...path]",
						params: { serverId: server.id, path: pathSegments(link.path) },
					});
					return;
				case "file":
					// The sample's files are on no computer, so there is nothing for Safari to open.
					if (sample) {
						Alert.alert(
							"Open this file on a computer",
							"This file is part of the sample server. It opens on a computer, from a real server.",
						);
						return;
					}
					// Safari holds no session, so a server that needs pairing would refuse it.
					if (pairs) {
						Alert.alert(
							"Open this file on your computer",
							"This server needs pairing, and the browser this file would open in is not paired with it.",
						);
						return;
					}
					if (origin !== undefined) void Linking.openURL(fileUrl(origin, link.path));
					return;
				case "web":
					void Linking.openURL(link.url);
					return;
				case "none":
					return;
			}
		}
		const assetUrl = (src: string) => assetUrlOn(origin, src);
		// Only the server's own address gets its session, never another site's image (A2).
		const assetHeaders = sessionHeadersFor(origin, imageToken);
		return {
			...appDocumentEnvironment,
			components: SCREEN_COMPONENTS,
			// A new address makes a new environment, so every image reloads from it.
			assetUrl,
			assetHeaders,
			renderTaskBox: (item) => <DocumentTaskBox item={item} />,
			openLink,
		};
	}, [origin, path, router, documentRoute, server.id, pairs, sample, imageToken]);
	const docContext = useMemo(() => ({ path }), [path]);
	// The tables' sort, filters and units, kept on this device per server (never in the document).
	const tableStorage = useMemo(() => serverBlockStorage(deviceStorage, server.id), [server.id]);
	// Selected text starts a thread, except on a restricted server, which takes no writes (KA14).
	const { blocks: treeBlocks, startDraft } = model;
	const restricted = server.permissions === "restricted";
	const cellAnchors = (server.cellAnchors ?? 0) >= 1;
	const selection = useMemo<DocumentSelection>(
		() => ({ blocks: treeBlocks, startThread: restricted ? null : startDraft, cellAnchors }),
		[treeBlocks, restricted, startDraft, cellAnchors],
	);

	const { refetch } = query;
	const refetchComments = comments.refetch;
	const pull = usePullToRefresh(
		useCallback(async () => {
			const [result] = await Promise.all([
				refetch(),
				refetchComments(),
				queryClient.invalidateQueries({
					predicate: (cached) => isApiExplorerQueryOf(server.id, path)(cached.queryKey),
				}),
			]);
			return result;
		}, [refetch, refetchComments, queryClient, server.id, path]),
	);

	if (
		server.treeSchemaVersion > TREE_SCHEMA_VERSION ||
		(tree && tree.schemaVersion > TREE_SCHEMA_VERSION)
	) {
		return (
			<StateView title={title} server={server}>
				<Heading level={2}>{title}</Heading>
				<Text paragraph={true}>Update the app to read this server.</Text>
				<Text tone="muted" size="sm" paragraph={true}>
					This server sends documents in a newer form than this version of the app can show.
				</Text>
			</StateView>
		);
	}

	// A document the server will not give any more (deleted, renamed, grown too large) says so,
	// even when an earlier read of it is still in the cache; any other failure keeps that read.
	const terminal = TERMINAL_CODES.has(codeOf(query.error) ?? "");
	if (!data || terminal) {
		if (!data && query.isPending) {
			return (
				<StateView title={title} server={server}>
					<View className="py-6" accessibilityLabel="Loading the document">
						<ActivityIndicator size="small" />
					</View>
				</StateView>
			);
		}
		const error = query.error;
		const code = codeOf(error);
		return (
			<StateView
				title={title}
				server={server}
				refreshing={pull.refreshing}
				onRefresh={pull.onRefresh}
			>
				<Heading level={2}>{baseName(path)}</Heading>
				{error instanceof UnreachableServerError ? (
					<View className="flex-row items-center gap-3 py-3">
						<Icon name="cloud-off" size="md" className="text-text-subtle" />
						<View className="flex-1">
							<Text weight="semibold">{displayName(server)}</Text>
							<Text size="sm" tone="muted">
								{error.message}
							</Text>
						</View>
					</View>
				) : error instanceof NeedsPairingError ? (
					<NeedsPairing error={error} />
				) : code === "NOT_FOUND" ? (
					<Text paragraph={true}>
						This document is not on the server, or the server will not show it.
					</Text>
				) : code === "PAYLOAD_TOO_LARGE" ? (
					<Text paragraph={true}>This document is too large to show.</Text>
				) : (
					<Text paragraph={true}>{error?.message ?? "The document could not be read."}</Text>
				)}
				<Text size="sm" tone="muted" paragraph={true}>
					Pull down to try again.
				</Text>
			</StateView>
		);
	}

	const failed = rows
		? rows.rows.flatMap((row) => row.nodes.filter((node) => node.type === "error"))
		: [];
	const hasTitle = data.document.children.some(
		(node) => node.type === "section" && node.level === 1,
	);
	const header = (
		<View>
			{hasTitle ? null : <Heading level={1}>{title}</Heading>}
			{failed.length > 0 ? (
				<Pressable
					role="button"
					onPress={() => {
						const first = failed[0];
						if (first?.type === "error") reveal(first.id);
					}}
					className="my-2 flex-row items-center gap-2 rounded border border-status-danger-fg/30 bg-status-danger-bg p-3"
				>
					<Icon name="triangle-alert" size="sm" className="text-status-danger-fg" />
					<Text size="sm" className="flex-1 text-status-danger-fg">
						{failed.length === 1
							? "One part of this document could not be read. It is shown as its source."
							: `${failed.length} parts of this document could not be read. They are shown as their source.`}
					</Text>
				</Pressable>
			) : null}
		</View>
	);

	// In a wide window the comments are a column beside the document, unless a sheet opened in
	// a narrow one is still up.
	const column = panelOpen && placement === "beside" && sheetKey === null;
	// The text column's width, for an image in a line of text to size itself in numbers: the
	// measured width of the area the document and the comments share (the window's until it is
	// measured), less the comments column. Reckoned, not measured from the pane, so it is right in
	// the same render that opens or closes the column.
	const paneWidth = (measuredArea ?? window.width) - (column ? PANEL_WIDTH : 0);
	const columnWidth = Math.max(
		0,
		paneWidth - sideInsets.paddingLeft - (column ? COLUMN_GUTTER : sideInsets.paddingRight),
	);

	// The document's Comments and Contents: header buttons on iOS, a floating menu on Android.
	const contentsAction = lines.length > 0 ? openContents : undefined;
	const commentsAction = commentsAvailable
		? {
				open: model.grouped.open.length + model.grouped.detached.length,
				// Opens the comments, or closes them: the column from here, and the sheet (the top
				// route while it is up) by going back from it.
				onPress: () => {
					if (sheetKey !== null) router.back();
					else model.setOpen(!model.open);
				},
			}
		: undefined;

	return (
		<DocumentEnvironmentProvider value={environment}>
			<BlockStateStorageContext value={tableStorage}>
				<DocContext value={docContext}>
					<FootnoteContext value={footnotes ?? EMPTY_FOOTNOTES}>
						<TabSelectionContext value={tabSelection}>
							<TaskTogglesProvider value={toggles}>
								<ApiExplorerHostContext value={explorerHost}>
									<CommentHighlightsContext value={model.store}>
										<DocumentSelectionContext value={selection}>
											<SelectableBlockContext value={selectableBlock}>
												<CellMenuContext value={CellMenu}>
													<SubjectScrollContext value={keepAbove}>
														<HeaderHeightInto target={headerHeight} />
														<Header
															title={title}
															server={server}
															onContents={contentsAction}
															comments={commentsAction}
														/>
														<KeyboardAvoidingView
															behavior="padding"
															style={{ flex: 1 }}
															onLayout={(event) => setMeasuredArea(event.nativeEvent.layout.width)}
														>
															{/* The list keeps the area's whole width, and room for the column is padding inside
													    it: the list lays its rows out at their final width in the same render the
													    column opens or closes in, so the text wraps once. The column is drawn over
													    that padding and slides on its own. */}
															<View ref={pane} style={{ flex: 1 }} testID="document-pane">
																<ColumnWidthContext value={columnWidth}>
																	<FlashList
																		ref={listRef}
																		data={items}
																		keyExtractor={(item) =>
																			item.kind === "row" ? item.row.key : "~footnotes"
																		}
																		getItemType={(item) =>
																			item.kind === "row" ? rowType(item.row) : "footnotes"
																		}
																		renderItem={({ item, index: position }) =>
																			item.kind === "row" ? (
																				<RowView
																					nodes={item.row.nodes}
																					row={position}
																					store={model.store}
																				/>
																			) : index ? (
																				<Footnotes index={index} />
																			) : null
																		}
																		ListHeaderComponent={header}
																		contentInsetAdjustmentBehavior="automatic"
																		contentContainerStyle={{
																			...sideInsets,
																			// Beside the panel the document keeps a gutter from it, not from the window.
																			...(column
																				? { paddingRight: PANEL_WIDTH + COLUMN_GUTTER }
																				: {}),
																			paddingTop: DOCUMENT_TOP_PADDING,
																			paddingBottom: DOCUMENT_BOTTOM_PADDING,
																		}}
																		refreshControl={
																			<RefreshControl
																				refreshing={pull.refreshing}
																				onRefresh={pull.onRefresh}
																			/>
																		}
																		scrollIndicatorInsets={{ right: column ? PANEL_WIDTH : 0 }}
																		testID="document-content"
																	/>
																</ColumnWidthContext>
															</View>
															<CommentsDock open={column}>
																<CommentsColumn
																	model={model}
																	loading={sheetView.loading}
																	failure={sheetView.failure}
																	onRetry={sheetView.onRetry}
																	actions={sheetView.actions}
																/>
															</CommentsDock>
														</KeyboardAvoidingView>
														<DocumentActions
															comments={commentsAction}
															onContents={contentsAction}
															inFront={focused}
														/>
													</SubjectScrollContext>
												</CellMenuContext>
											</SelectableBlockContext>
										</DocumentSelectionContext>
									</CommentHighlightsContext>
								</ApiExplorerHostContext>
							</TaskTogglesProvider>
						</TabSelectionContext>
					</FootnoteContext>
				</DocContext>
			</BlockStateStorageContext>
		</DocumentEnvironmentProvider>
	);
}

const NO_THREADS: readonly never[] = [];

const EMPTY_FOOTNOTES: FootnoteInfo = {
	numbers: new Map(),
	counts: new Map(),
	occurrences: new WeakMap(),
	references: [],
};
