import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import type { CommentThread } from "@mdxserve/client/comments/threads";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY, type SavedServer } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";
import { inUnfoldedLandscape } from "./unfolded-landscape";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const STUDIO = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const STUDIO_URL = "https://studio.tail1.ts.net";
const DOC = "/srv/example/guide.md";
const DOC_URL = `/s/${STUDIO}/doc/srv/example/guide.md`;

/** The server's answer; `cellAnchors` 1 is a server that stores table cell anchors. */
function info(cellAnchors?: number): ServerInfo {
	return {
		id: STUDIO,
		name: "Studio",
		version: "0.7.0",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
		...(cellAnchors === undefined ? {} : { cellAnchors }),
	};
}

function known(): SavedServer {
	return {
		id: STUDIO,
		name: "Studio",
		version: "0.7.0",
		permissions: "full",
		treeSchemaVersion: 1,
		addedAt: "2026-11-27T12:00:00.000Z",
		addresses: [{ url: STUDIO_URL, source: "manual" }],
	};
}

const text = (value: string) => ({ type: "text", value });
const paragraph = (...children: unknown[]) => ({ type: "paragraph", children });

/** A guide: a Markdown table of timings and a DataTable of costs, under a Costs heading. */
function guide(costs = COSTS) {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "guide",
				level: 1,
				heading: [text("Guide")],
				children: [
					paragraph(text("Alpha beta gamma delta")),
					{
						type: "table",
						id: "markdown-table-v2-timings",
						persist: true,
						align: [null, null],
						head: [[text("Service")], [text("Mean")]],
						rows: [
							[[text("Search")], [text("1500ms")]],
							[[text("Billing")], [text("250ms")]],
						],
					},
					{
						type: "component",
						id: "costs",
						name: "DataTable",
						props: {
							rowKey: "service",
							columns: [
								{ key: "service", label: "Service", type: "text" },
								{ key: "cost", label: "Monthly cost", type: "currency", currency: "USD" },
								{ key: "requests", label: "Requests", type: "number" },
							],
							data: costs,
						},
						children: [],
					},
				],
			},
		],
	};
}

const COSTS = [
	{ service: "Search", cost: 1234.5, requests: 12000 },
	{ service: "Billing", cost: 80, requests: 40 },
];

function thread(
	id: string,
	anchor: CommentThread["anchor"],
	options: { resolved?: boolean; replies?: string[] } = {},
): CommentThread {
	return {
		id,
		resolved: options.resolved ?? false,
		anchor,
		messages: [
			{
				id: `${id}-1`,
				author: "human",
				body: `Question ${id}`,
				createdAt: "2026-11-27T12:00:00.000Z",
			},
			...(options.replies ?? []).map((body, position) => ({
				id: `${id}-r${position}`,
				author: "agent" as const,
				body,
				createdAt: "2026-11-27T12:05:00.000Z",
			})),
		],
	} as CommentThread;
}

let mockThreads: CommentThread[] = [];
const mockDocuments = new Map<string, () => unknown>();
const mockGetDocument = jest.fn(async ({ path }: { path: string }) => {
	const answer = mockDocuments.get(path);
	if (!answer)
		throw Object.assign(new Error(`Not found: ${path}`), { data: { code: "NOT_FOUND" } });
	return answer();
});
const mockGetDocComments = jest.fn(async (_: { path: string }) => ({
	threads: mockThreads,
	diagnostics: [],
}));
const mockScrollToIndex = jest.fn();
const mockProbeAnswers = new Map<string, ProbeResult>();
const mockProbe = jest.fn(
	async (origin: string): Promise<ProbeResult> =>
		mockProbeAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" },
);
/** Like the server: a write that lands is what the next read of the threads returns. */
async function mockWrite(answer: Promise<{ threads: CommentThread[] }>) {
	const result = await answer;
	mockThreads = result.threads;
	return result;
}
const mockAddReply = jest.fn(async (_: unknown) => ({ threads: mockThreads }));
const mockEdit = jest.fn(async (_: unknown) => ({ threads: mockThreads }));
const mockSetResolved = jest.fn(async (_: unknown) => ({ threads: mockThreads }));

jest.mock("../src/servers/probe", () => ({
	createProbe: () => (origin: string) => mockProbe(origin),
}));

jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		getDocument: { query: mockGetDocument },
		getDocComments: { query: mockGetDocComments },
		addCommentReply: { mutate: (input: unknown) => mockWrite(mockAddReply(input)) },
		editComment: { mutate: (input: unknown) => mockWrite(mockEdit(input)) },
		setCommentThreadResolved: { mutate: (input: unknown) => mockWrite(mockSetResolved(input)) },
	}),
}));

// The list's scrollToIndex is what moves the document to a thread's text, so the test watches it.
jest.mock("@shopify/flash-list", () => {
	const actual = jest.requireActual<typeof import("@shopify/flash-list")>("@shopify/flash-list");
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		...actual,
		FlashList: ({ ref, ...props }: { ref?: { current: unknown } }) =>
			createElement(actual.FlashList as never, {
				...props,
				ref: (handle: { scrollToIndex: unknown } | null) => {
					if (handle) handle.scrollToIndex = mockScrollToIndex;
					if (ref) ref.current = handle;
				},
			}),
	};
});

type MockDocListeners = Set<(path: string, cause: string) => void>;
const mockSockets = new Map<string, { docListeners: MockDocListeners }>();

jest.mock("@mdxserve/client/live-update", () => ({
	createLiveUpdates: (origin: string) => {
		const socket = { docListeners: new Set() as MockDocListeners };
		mockSockets.set(origin, socket);
		return {
			joinDocument() {},
			leaveDocument() {},
			onDocChanged: (listener: (path: string, cause: string) => void) => {
				socket.docListeners.add(listener);
				return () => socket.docListeners.delete(listener);
			},
			onListingChanged: () => () => {},
			onRootsChanged: () => () => {},
			onOpenRequest: () => () => {},
			reportFocus() {},
			close() {},
		};
	},
}));

async function seed(server: SavedServer) {
	await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [server] }));
}

interface HostElement {
	type: string;
	props: Record<string, any>;
	children: (HostElement | string)[] | null;
}

function allHosts(tree: unknown, type: string): HostElement[] {
	if (tree === null || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap((child) => allHosts(child, type));
	const element = tree as HostElement;
	return [...(element.type === type ? [element] : []), ...allHosts(element.children ?? [], type)];
}

/** The header's trailing items, as the native stack receives them. */
function headerItems(): Array<Record<string, any>> {
	const header = allHosts(screen.toJSON(), "RNSScreenStackHeaderConfig").find(
		(candidate) => candidate.props.title === "guide.md",
	);
	return (header?.props.headerRightBarButtonItems ?? []) as Array<Record<string, any>>;
}

function commentsItem() {
	return headerItems().find((item) => String(item.accessibilityLabel ?? "").startsWith("Comments"));
}

async function openDocument() {
	await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
	await screen.findByRole("heading", { name: "Guide" });
}

async function openPanel() {
	await waitFor(() => expect(commentsItem()).toBeDefined());
	await act(async () => commentsItem()!.onPress());
	await screen.findByTestId("comments-panel");
}

async function selectThread(quote: string) {
	await fireEvent.press(screen.getByLabelText(`Show in the document: ${quote}`));
}

/** A comment on the DataTable's Search cost, made when it was $1,234.50. */
const COST = thread("cost", {
	heading: "Guide",
	block: "1234.5",
	quote: "1234.5",
	cell: {
		version: 1,
		table: "costs",
		column: { key: "cost", label: "Monthly cost", index: 1 },
		row: { id: "Search", occurrence: 1, index: 0 },
		context: [{ column: "Requests", value: "12000" }],
	},
});
/** A comment made by text on the Markdown table's Billing cell, before cell anchors. */
const LEGACY = thread("legacy", { heading: "Guide", block: "Billing", quote: "ill" });

beforeEach(async () => {
	await AsyncStorage.clear();
	mockProbeAnswers.clear();
	mockDocuments.clear();
	mockAddReply.mockReset();
	mockEdit.mockReset();
	mockSetResolved.mockReset();
	mockScrollToIndex.mockClear();
	mockThreads = [];
	mockDocuments.set(DOC, () => ({ document: guide(), version: "v1" }));
	await seed(known());
	mockProbeAnswers.set(STUDIO_URL, { kind: "ok", info: info(1) });
});

// The comments are a column beside the document here, as on an unfolded Duo in landscape.
inUnfoldedLandscape();

describe("comments on table cells", () => {
	it("lists a cell's thread with its row and column, and moves the document to its table", async () => {
		mockThreads = [COST];
		await openDocument();
		await openPanel();
		const listed = screen.getByTestId("thread-cost");
		expect(within(listed).getByText("Search · Monthly cost")).toBeOnTheScreen();
		expect(within(listed).queryByText(/has changed|not found/)).toBeNull();
		// The DataTable's row holds the thread's marker, and choosing the thread scrolls to it.
		const marker = screen.getByLabelText("1 comment");
		const row = Number(String(marker.props.testID).replace("row-marker-", ""));
		// Rows: the heading, the paragraph, the Markdown table, the DataTable.
		expect(row).toBe(3);
		mockScrollToIndex.mockClear();
		await selectThread("1234.5, Search · Monthly cost");
		await waitFor(() =>
			expect(mockScrollToIndex).toHaveBeenCalledWith(expect.objectContaining({ index: row })),
		);
	});

	it("says when the cell's value changed, and when its row is gone", async () => {
		mockThreads = [COST];
		mockDocuments.set(DOC, () => ({
			document: guide([{ ...COSTS[0], cost: 99 }, COSTS[1]]),
			version: "v2",
		}));
		await openDocument();
		await openPanel();
		expect(
			within(screen.getByTestId("thread-cost")).getByText(
				"This cell has changed since the comment was written.",
			),
		).toBeOnTheScreen();
		await screen.unmount();
		mockDocuments.set(DOC, () => ({ document: guide([COSTS[1]]), version: "v3" }));
		await openDocument();
		await openPanel();
		expect(
			within(screen.getByTestId("thread-cost")).getByText(
				"Original cell not found. Showing on the table.",
			),
		).toBeOnTheScreen();
	});

	it("gives a thread made by text on a cell its cell anchor with the next reply", async () => {
		mockThreads = [LEGACY];
		mockAddReply.mockImplementation(async () => ({ threads: [LEGACY] }));
		await openDocument();
		await openPanel();
		// The whole cell is the thread's: named by its row and column.
		expect(
			within(screen.getByTestId("thread-legacy")).getByText("Billing · Service"),
		).toBeOnTheScreen();
		await selectThread("ill, Billing · Service");
		await fireEvent.changeText(screen.getByLabelText("Reply"), "Still true?");
		await fireEvent.press(screen.getByRole("button", { name: "Send reply" }));
		await waitFor(() => expect(mockAddReply).toHaveBeenCalledTimes(1));
		expect(mockAddReply).toHaveBeenCalledWith({
			path: DOC,
			threadId: "legacy",
			body: "Still true?",
			upgrade: {
				value: "Billing",
				cell: {
					version: 1,
					table: "markdown-table-v2-timings",
					column: { label: "Service", index: 0 },
					row: { id: "Billing", occurrence: 1, index: 1 },
					context: [{ column: "Mean", value: "250ms" }],
				},
			},
		});
	});

	it("sends no upgrade for a thread that has a cell anchor, nor to a server without them", async () => {
		mockThreads = [COST, LEGACY];
		mockSetResolved.mockImplementation(async () => ({ threads: [COST, LEGACY] }));
		await openDocument();
		await openPanel();
		await selectThread("1234.5, Search · Monthly cost");
		await fireEvent.press(
			within(screen.getByTestId("thread-cost")).getByRole("button", { name: "Resolve thread" }),
		);
		await waitFor(() => expect(mockSetResolved).toHaveBeenCalledTimes(1));
		expect(mockSetResolved).toHaveBeenLastCalledWith({
			path: DOC,
			threadId: "cost",
			resolved: true,
		});
		await screen.unmount();
		mockProbeAnswers.set(STUDIO_URL, { kind: "ok", info: info() });
		await openDocument();
		await openPanel();
		await selectThread("ill, Billing · Service");
		await fireEvent.press(
			within(screen.getByTestId("thread-legacy")).getByRole("button", { name: "Resolve thread" }),
		);
		await waitFor(() => expect(mockSetResolved).toHaveBeenCalledTimes(2));
		expect(mockSetResolved).toHaveBeenLastCalledWith({
			path: DOC,
			threadId: "legacy",
			resolved: true,
		});
	});
});
