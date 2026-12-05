import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { ActionSheetIOS, Text } from "react-native";
import "../src/global.css";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import {
	photoResult,
	photoResultAlone,
	photoResultResponses,
} from "../../../packages/client/tests/api-explorer/photo-api";
import {
	invitesAlone,
	invitesResult,
} from "../../../packages/client/tests/api-explorer/invites-api";
import { ApiExplorerBlock, ApiExplorerHostContext } from "../src/document/ApiExplorerBlock";
import type { SavedServer } from "../src/servers/store";
import type { KeyValueStorage } from "../src/servers/storage";
import { ApiExplorerSettingsProvider } from "../src/settings/ApiExplorerSettingsProvider";

/** What `getApiExplorer` answers, by block id: an Error fails it, a missing id never answers. */
const mockAnswers = new Map<string, unknown>();
jest.mock("../src/servers/server-query", () => ({
	useServerQueryOptions: () => (_server: unknown, procedure: string, input: { id: string }) => ({
		queryKey: ["server", procedure, input],
		queryFn: () => {
			const answer = mockAnswers.get(input.id);
			if (answer instanceof Error) return Promise.reject(answer);
			return answer === undefined ? new Promise(() => {}) : Promise.resolve(answer);
		},
		retry: false,
	}),
}));

const SERVER = { id: "server" } as SavedServer;

function memoryStorage(values = new Map<string, string>()): KeyValueStorage & {
	values: Map<string, string>;
} {
	return {
		values,
		getItem: async (key) => values.get(key) ?? null,
		setItem: async (key, value) => {
			values.set(key, value);
		},
	};
}

/** Stands in for the development build's selectable text, which the explorer must never use. */
function SelectableStandIn() {
	return <Text testID="selectable-block">selectable</Text>;
}

const clients: QueryClient[] = [];
let storage = memoryStorage();
let reveal = jest.fn<(row: unknown) => void>();
let sheet: jest.SpiedFunction<typeof ActionSheetIOS.showActionSheetWithOptions>;

beforeEach(() => {
	storage = memoryStorage();
	reveal = jest.fn<(row: unknown) => void>();
	sheet = jest.spyOn(ActionSheetIOS, "showActionSheetWithOptions").mockImplementation(() => {});
});

afterEach(() => {
	// Stop each query client's garbage collection timers, so the test run can end.
	for (const client of clients.splice(0)) client.clear();
	mockAnswers.clear();
	sheet.mockRestore();
});

function Providers({ children }: { children: ReactNode }) {
	const client = new QueryClient();
	clients.push(client);
	return (
		<QueryClientProvider client={client}>
			<ApiExplorerSettingsProvider storage={storage}>
				<BlockStateStorageContext value={createMemoryBlockStorage()}>
					<ApiExplorerHostContext value={{ server: SERVER, reveal }}>
						<DocContext value={{ path: "/docs/plan.md" }}>
							<SelectableBlockContext value={SelectableStandIn}>{children}</SelectableBlockContext>
						</DocContext>
					</ApiExplorerHostContext>
				</BlockStateStorageContext>
			</ApiExplorerSettingsProvider>
		</QueryClientProvider>
	);
}

async function show(id: string) {
	const result = await render(
		<Providers>
			<ApiExplorerBlock id={id} interfaceType="http" spec="./openapi.yaml" />
		</Providers>,
	);
	// The stored settings and the answer arrive after the first render.
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	return result;
}

/**
 * Picks `choice` in the action sheet the last press opened, after checking the sheet's title
 * and that its current choice is marked.
 */
async function choose(title: string, choice: string) {
	const [options, callback] = sheet.mock.calls.at(-1)!;
	expect(options.title).toBe(title);
	expect(options.options.at(-1)).toBe("Cancel");
	expect(options.options.some((option) => option.endsWith(" ✓"))).toBe(true);
	const index = options.options.findIndex((option) => option.replace(/ ✓$/, "") === choice);
	expect(index).toBeGreaterThanOrEqual(0);
	await act(async () => callback(index));
}

const press = async (element: Parameters<typeof fireEvent.press>[0]) => {
	await act(async () => fireEvent.press(element));
};
const openPhotos = () => press(screen.getByLabelText(/^GET \/photos, List photos/));
const hasText = (text: string | RegExp) => screen.queryAllByText(text).length > 0;

describe("the ApiExplorer block in the app", () => {
	it("says it is loading until the server answers", async () => {
		await show("pending");
		expect(screen.getByText("Loading the API…")).toBeOnTheScreen();
	});

	it.each([
		["missing", "The spec file was not found"],
		["outside-root", "The spec file is outside this folder"],
		["too-large", "The spec file is too large to show"],
		["unparseable", "The spec file could not be read"],
		["unsupported-format", "The spec's format is not supported"],
	])("says why a spec cannot be shown: %s", async (reason, title) => {
		mockAnswers.set("broken", {
			kind: "spec-unavailable",
			reason,
			message: `The spec cannot be shown (${reason}).`,
		});
		await show("broken");
		expect(screen.getByText(title)).toBeOnTheScreen();
		expect(screen.getByText(`The spec cannot be shown (${reason}).`)).toBeOnTheScreen();
	});

	it("says so when the document no longer has the block", async () => {
		mockAnswers.set("gone", { kind: "no-block" });
		await show("gone");
		expect(screen.getByText("This API explorer was not found")).toBeOnTheScreen();
	});

	it("says so when the request fails, as on a server older than the explorer", async () => {
		mockAnswers.set("failing", new Error("No procedure getApiExplorer"));
		await show("failing");
		expect(screen.getByText("The API explorer could not load")).toBeOnTheScreen();
		expect(screen.getByText("No procedure getApiExplorer")).toBeOnTheScreen();
	});

	it("shows a spec alone with no View as menu or Changed only", async () => {
		mockAnswers.set("alone", photoResultAlone);
		await show("alone");
		expect(screen.getByText("Photo Library API")).toBeOnTheScreen();
		expect(hasText("View as")).toBe(false);
		expect(hasText("Changed only")).toBe(false);
		expect(screen.getByLabelText(/^GET \/albums, List albums$/)).toBeOnTheScreen();
	});

	it("draws its descriptions as plain text, never the document's selectable text (S58)", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		expect(
			screen.getByText("Resumable uploads, the photos they produce and the albums that hold them."),
		).toBeOnTheScreen();
		await openPhotos();
		expect(screen.queryByTestId("selectable-block")).toBeNull();
	});

	it("switches view through the View as action sheet", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		expect(hasText(/unchanged operations are hidden/)).toBe(true);
		await press(screen.getByLabelText("View as"));
		await choose("View as", "Release notes");
		expect(screen.getByText("Breaks existing clients")).toBeOnTheScreen();
		expect(screen.getByText("Needs the new server")).toBeOnTheScreen();
		await press(screen.getByLabelText("View as"));
		await choose("View as", "Compatibility chart");
		expect(screen.getByText("Server ships first")).toBeOnTheScreen();
	});

	it("shows a shape as Schema through the cog's action sheet, and keeps it on the device", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		await openPhotos();
		expect(hasText(/interface ListPhotosParams/)).toBe(true);
		await press(screen.getAllByLabelText("Show as")[0]!);
		await choose("Show as", "Schema");
		expect(hasText(/interface ListPhotosParams/)).toBe(false);
		expect(screen.getAllByText("cursor").length).toBeGreaterThan(0);
		expect(storage.values.get("mdxserve.api-explorer.shape-view")).toBe('"schema"');
	});

	it("keeps the language on the device, so it survives a remount", async () => {
		mockAnswers.set("compared", photoResult);
		const first = await show("compared");
		await openPhotos();
		await press(screen.getAllByLabelText("Language: TypeScript")[0]!);
		await choose("Language", "Go");
		expect(storage.values.get("mdxserve.api-explorer.language")).toBe('"go"');
		await first.unmount();

		await show("compared");
		await openPhotos();
		expect(screen.getAllByLabelText("Language: Go").length).toBeGreaterThan(0);
		expect(hasText(/type ListPhotosParams struct/)).toBe(true);
	});

	it("hides every note and the rows' arrows with Compatibility notes off, keeping the marks", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		await openPhotos();
		expect(hasText(/≤ 100 → ≤ 200/)).toBe(true);
		expect(hasText(/needs the new server/)).toBe(true);
		expect(
			screen.getByLabelText(
				"GET /photos, List photos, breaks existing clients, needs the new server",
			),
		).toBeOnTheScreen();

		await press(screen.getAllByRole("switch", { name: "Compatibility notes" })[0]!);
		expect(hasText(/≤ 100 → ≤ 200/)).toBe(false);
		expect(hasText(/needs the new server/)).toBe(false);
		expect(hasText(/breaks existing clients/)).toBe(false);
		expect(screen.getByLabelText("GET /photos, List photos")).toBeOnTheScreen();
		expect(screen.getAllByLabelText("Changed").length).toBeGreaterThan(0);
		expect(storage.values.get("mdxserve.api-explorer.compatibility-notes")).toBe("false");
	});

	it("opens an operation from Release notes in the API explorer and scrolls the document to it", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		await press(screen.getByLabelText("View as"));
		await choose("View as", "Release notes");
		await press(screen.getAllByLabelText("Open GET /photos in the API explorer")[0]!);
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		expect(hasText("Breaks existing clients")).toBe(false);
		expect(hasText(/interface ListPhotosParams/)).toBe(true);
		expect(reveal).toHaveBeenCalledTimes(1);
		expect(reveal.mock.calls[0]![0]).toBeTruthy();
	});

	it("names the counts in a card on a tap, which a tap outside it closes", async () => {
		mockAnswers.set("compared", photoResult);
		await show("compared");
		await press(screen.getByLabelText(/^Differences from the before spec:/));
		expect(screen.getByText("Compared with openapi-v1.yaml")).toBeOnTheScreen();
		// VoiceOver stays in the card (it is modal) and leaves it with its escape gesture; a tap
		// anywhere outside lands on the layer behind it.
		await press(screen.getByLabelText("Close", { includeHiddenElements: true }));
		expect(screen.queryByText("Compared with openapi-v1.yaml")).toBeNull();
	});

	describe("an operation's responses, as an accordion", () => {
		const openReadPhoto = () =>
			press(screen.getByLabelText(/^GET \/photos\/\{photoId\}, Read a photo/));
		const responseRow = (status: string) =>
			screen.getByRole("button", { name: new RegExp(`^${status},`) });
		const expanded = () =>
			screen
				.queryAllByRole("button", { name: /^\d{3},/, expanded: true })
				.map((element) => String(element.props.accessibilityLabel).split(",")[0]);
		const viewer = (status: string) => screen.queryByLabelText(`${status} response body, code`);

		beforeEach(() => {
			mockAnswers.set("responses", photoResultResponses);
		});

		it("lists the 2xx responses first, each with its description and what changed", async () => {
			await show("responses");
			await openReadPhoto();
			expect(
				screen.getAllByLabelText(/^\d{3}, /).map((element) => element.props.accessibilityLabel),
			).toEqual([
				"200, The photo., Changed",
				"404, No photo has this id.",
				"410, The photo was deleted., Added",
				"500, The store is down., Removed",
			]);
		});

		it("draws a response with no body as a row that cannot open", async () => {
			await show("responses");
			await openReadPhoto();
			expect(screen.getByLabelText("410, The photo was deleted., Added")).toBeOnTheScreen();
			expect(screen.queryByRole("button", { name: /^410,/ })).toBeNull();
		});

		it("opens the first response with a body, and one at a time", async () => {
			await show("responses");
			await openReadPhoto();
			expect(expanded()).toEqual(["200"]);
			expect(viewer("200")).toBeOnTheScreen();

			await press(responseRow("404"));
			expect(expanded()).toEqual(["404"]);
			expect(viewer("200")).toBeNull();
			expect(viewer("404")).toBeOnTheScreen();
		});

		it("closes the open row, leaving none open, and keeps that while the operation closes and opens", async () => {
			await show("responses");
			await openReadPhoto();
			await press(responseRow("200"));
			expect(expanded()).toEqual([]);
			expect(viewer("200")).toBeNull();

			await openReadPhoto();
			await openReadPhoto();
			expect(expanded()).toEqual([]);
			await press(responseRow("500"));
			expect(expanded()).toEqual(["500"]);
			await openReadPhoto();
			await openReadPhoto();
			expect(expanded()).toEqual(["500"]);
		});
	});

	describe("the Types section", () => {
		const settle = () =>
			act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 0));
			});

		it("draws a Types group after the last operation, one row per declared type", async () => {
			mockAnswers.set("types", photoResultAlone);
			await show("types");
			expect(screen.getByText("Types")).toBeOnTheScreen();
			const labels = screen
				.getAllByRole("button")
				.map((element) => String(element.props.accessibilityLabel ?? ""));
			const lastOperation = labels.indexOf("POST /albums, Create an album");
			const firstType = labels.indexOf("Photo, 9 fields");
			expect(lastOperation).toBeGreaterThanOrEqual(0);
			expect(firstType).toBeGreaterThan(lastOperation);
			expect(labels.filter((label) => /^[A-Za-z]+, \d+ (fields?|values?)$/.test(label))).toEqual(
				expect.arrayContaining(["Album, 5 fields", "Error, 3 fields"]),
			);
		});

		it("opens a type to its description, its shape and the operations that use it", async () => {
			mockAnswers.set("types", photoResultAlone);
			await show("types");
			await press(screen.getByLabelText("Photo, 9 fields"));
			expect(screen.getByText("A stored photo, with a signed URL per variant.")).toBeOnTheScreen();
			expect(screen.getByLabelText("Photo type, code")).toBeOnTheScreen();
			expect(screen.getByText("Used by")).toBeOnTheScreen();
			expect(
				screen
					.getAllByLabelText(/^Open .* in the API explorer$/)
					.map((element) => element.props.accessibilityLabel ?? element.props["aria-label"]),
			).toEqual([
				"Open POST /uploads/{uploadId}/complete (200) in the API explorer",
				"Open POST /photos (201) in the API explorer",
				"Open GET /photos/{photoId} (200) in the API explorer",
				"Open PATCH /photos/{photoId} (200) in the API explorer",
			]);
			expect(screen.queryByLabelText("Go to type Photo")).toBeNull();
			expect(screen.getAllByLabelText("Go to type Variant").length).toBeGreaterThan(0);
		});

		it("opens an operation from a Used by chip and scrolls the document to it", async () => {
			mockAnswers.set("types", photoResultAlone);
			await show("types");
			await press(screen.getByLabelText("Photo, 9 fields"));
			expect(screen.queryByLabelText("Request body, code")).toBeNull();
			await press(screen.getByLabelText("Open POST /photos (201) in the API explorer"));
			await settle();
			expect(screen.getByLabelText("Request body, code")).toBeOnTheScreen();
			expect(reveal).toHaveBeenCalledTimes(1);
			expect(reveal.mock.calls[0]![0]).toBeTruthy();
		});

		it("opens a type from its name in the Code view, clearing a filter that hides it", async () => {
			mockAnswers.set("types", photoResultAlone);
			await show("types");
			const field = screen.getByLabelText("Filter operations and types");
			await act(async () => fireEvent.changeText(field, "albums"));
			expect(screen.queryByLabelText("Album, 5 fields")).toBeNull();
			await press(screen.getByLabelText(/^GET \/albums, List albums/));
			await press(screen.getAllByLabelText("Go to type Album")[0]!);
			await settle();
			expect(screen.getByLabelText("Filter operations and types").props.value).toBe("");
			expect(screen.getByLabelText("Album type, code")).toBeOnTheScreen();
			expect(reveal).toHaveBeenCalledTimes(1);
			expect(reveal.mock.calls[0]![0]).toBeTruthy();
		});

		it("hides an unchanged type with Changed only, and keeps counting operations alone", async () => {
			mockAnswers.set("types", photoResult);
			await show("types");
			expect(screen.queryByLabelText("Error, 3 fields")).toBeNull();
			expect(screen.getByLabelText("Photo, 9 fields, Changed")).toBeOnTheScreen();
			expect(screen.getByLabelText("Thumbnail, 1 field, Removed")).toBeOnTheScreen();
			expect(
				screen.getByLabelText(/^Differences from the before spec:/).props.accessibilityLabel ??
					screen.getByLabelText(/^Differences from the before spec:/).props["aria-label"],
			).toBe(
				"Differences from the before spec: 5 operations added, 1 operation removed, 4 operations changed",
			);
		});
	});

	describe("a code interface", () => {
		const openInvite = () =>
			press(screen.getByLabelText(/^invite\(team_id, email, role\) returns Invite, /));

		it("groups methods by service with its kind, and draws no HTTP method, path or status", async () => {
			mockAnswers.set("code", invitesAlone);
			await show("code");
			expect(screen.getByRole("heading", { name: "trait Mailer" })).toBeOnTheScreen();
			expect(screen.getByRole("heading", { name: "class InviteService" })).toBeOnTheScreen();
			expect(
				screen.getByLabelText(/^static normalize_email\(email\) returns string, /),
			).toBeOnTheScreen();
			expect(screen.getByLabelText(/^send\(to, subject, body\) returns void, /)).toBeOnTheScreen();
			expect(hasText(/POST|\/InviteService\//)).toBe(false);
		});

		it("opens a method to its signature, Input and Returns and Throws rows", async () => {
			mockAnswers.set("code", invitesAlone);
			await show("code");
			await openInvite();
			expect(screen.getByLabelText("Signature, TypeScript")).toBeOnTheScreen();
			expect(hasText(/role\?: Role,/)).toBe(true);
			expect(hasText("Input")).toBe(true);
			expect(hasText("Result")).toBe(true);
			expect(screen.getByLabelText("Returns, Invite")).toBeOnTheScreen();
			expect(screen.getByLabelText("Throws, InviteError")).toBeOnTheScreen();
			expect(screen.getByLabelText("Throws, MailError")).toBeOnTheScreen();
			expect(hasText(/application\/json|\bdefault\b/)).toBe(false);
		});

		it("writes the signature in the Code language chosen in its bar", async () => {
			mockAnswers.set("code", invitesAlone);
			await show("code");
			await openInvite();
			await press(screen.getAllByLabelText("Language: TypeScript")[0]!);
			await choose("Language", "Rust");
			expect(screen.getByLabelText("Signature, Rust")).toBeOnTheScreen();
			expect(hasText(/pub fn invite\(/)).toBe(true);
			expect(storage.values.get("mdxserve.api-explorer.language")).toBe('"rust"');
		});

		it("says callers and the implementation in Release notes and the chart", async () => {
			mockAnswers.set("code", invitesResult);
			await show("code");
			expect(hasText(/unchanged methods are hidden/)).toBe(true);
			await press(screen.getByLabelText("View as"));
			await choose("View as", "Release notes");
			expect(screen.getByText("Breaks existing callers")).toBeOnTheScreen();
			expect(screen.getByText("Needs the new implementation")).toBeOnTheScreen();
			await press(screen.getByLabelText("View as"));
			await choose("View as", "Compatibility chart");
			expect(screen.getByText("Implementation ships first")).toBeOnTheScreen();
			expect(screen.getByText("Callers ship first")).toBeOnTheScreen();
			expect(hasText(/clients?\b|server\b/i)).toBe(false);
		});
	});
});
