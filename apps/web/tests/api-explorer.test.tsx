// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import {
	field,
	object,
	photoResult,
	photoResultAlone,
	photoResultResponses,
	scalar,
} from "../../../packages/client/tests/api-explorer/photo-api";
import {
	invitesAlone,
	invitesResult,
} from "../../../packages/client/tests/api-explorer/invites-api";

/** What `getApiExplorer` answers, by block id; a missing id never answers (still loading). */
const answers = new Map<string, unknown>();
vi.mock("../src/api", () => ({
	trpc: {
		getApiExplorer: {
			queryOptions: (input: { path: string; id: string }, options: object) => ({
				...options,
				queryKey: ["getApiExplorer", { input }],
				queryFn: () => {
					const answer = answers.get(input.id);
					if (answer instanceof Error) return Promise.reject(answer);
					return answer === undefined ? new Promise(() => {}) : Promise.resolve(answer);
				},
			}),
		},
	},
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addListener() {},
		removeListener() {},
		addEventListener() {},
		removeEventListener() {},
	}));
	localStorage.clear();
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
	answers.clear();
});

async function show(id: string, onOpenSettings?: () => void) {
	const { default: ApiExplorer } = await import("../src/builtins/ApiExplorer");
	const { BlockSettingsContext } = await import("../src/builtins/block-settings");
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	await act(async () =>
		root.render(
			<QueryClientProvider client={queryClient}>
				<DocContext value={{ path: "/docs/plan.md" }}>
					<BlockSettingsContext value={onOpenSettings}>
						<ApiExplorer id={id} interfaceType="http" spec="./openapi.yaml" />
					</BlockSettingsContext>
				</DocContext>
			</QueryClientProvider>,
		),
	);
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

async function press(element: Element | null | undefined) {
	expect(element).toBeTruthy();
	await act(async () => {
		(element as HTMLElement).click();
	});
}

const byText = (text: string) =>
	[...host.querySelectorAll<HTMLElement>("*")].find(
		(element) => element.children.length === 0 && element.textContent === text,
	);
const button = (name: RegExp) =>
	[
		// A menu is on the page body, outside the block (the web's portal).
		...document.body.querySelectorAll<HTMLElement>(
			'[role="button"], button, [role="tab"], [role="menuitemradio"], [role="switch"]',
		),
	].find((element) => name.test(element.getAttribute("aria-label") ?? element.textContent ?? ""));

describe("the ApiExplorer block in the browser", () => {
	it("says it is loading until the server answers", async () => {
		await show("pending");
		expect(host.textContent).toContain("Loading the API…");
	});

	it.each([
		["missing", "The spec file was not found"],
		["outside-root", "The spec file is outside this folder"],
		["too-large", "The spec file is too large to show"],
		["unparseable", "The spec file could not be read"],
		["unsupported-format", "The spec's format is not supported"],
	])("says why a spec cannot be shown: %s", async (reason, title) => {
		answers.set("broken", {
			kind: "spec-unavailable",
			reason,
			message: `The spec cannot be shown (${reason}).`,
		});
		await show("broken");
		expect(host.querySelector('[role="alert"]')?.textContent).toBe(
			`${title}The spec cannot be shown (${reason}).`,
		);
	});

	it("has a settings button only where the block gives it one, on a message too", async () => {
		answers.set("alone", photoResultAlone);
		await show("alone");
		expect(button(/^Edit API explorer$/)).toBeUndefined();

		const onOpenSettings = vi.fn();
		await show("alone", onOpenSettings);
		await press(button(/^Edit API explorer$/));
		expect(onOpenSettings).toHaveBeenCalledTimes(1);

		answers.set("broken", { kind: "spec-unavailable", reason: "missing", message: "No file." });
		await show("broken", onOpenSettings);
		await press(button(/^Edit API explorer$/));
		expect(onOpenSettings).toHaveBeenCalledTimes(2);
	});

	it("says so when the request fails", async () => {
		answers.set("failing", new Error("Network down"));
		await show("failing");
		expect(host.querySelector('[role="alert"]')?.textContent).toContain("Network down");
	});

	it("shows a spec alone as the API explorer, with no View as menu or Changed only", async () => {
		answers.set("alone", photoResultAlone);
		await show("alone");
		expect(host.textContent).toContain("Photo Library API");
		expect(host.textContent).not.toContain("View as");
		expect(host.textContent).not.toContain("Changed only");
		expect(host.textContent).toContain("/albums");
		expect(host.querySelector("[data-api-explorer='alone']")).toBeTruthy();
	});

	it("with a before spec shows what changed, and views it as Release notes and a Compatibility chart", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		expect(host.textContent).toContain("unchanged operations are hidden");
		await press(button(/^View as$/));
		await press(button(/^Release notes$/));
		expect(host.textContent).toContain("Breaks existing clients");
		expect(host.textContent).toContain("Needs the new server");
		await press(button(/^View as$/));
		await press(button(/^Compatibility chart$/));
		expect(host.textContent).toContain("Server ships first");
		expect(host.textContent).toContain("Clients ship first");
	});

	it("keeps the client settings in this browser, so they survive a remount", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		await press(button(/GET\s*\/photos\s*List photos/));
		expect(host.textContent).toContain("interface ListPhotosParams");
		await press(host.querySelector('[aria-label="Show as"]'));
		await press(button(/^Schema$/));
		expect(host.textContent).not.toContain("interface ListPhotosParams");
		expect(localStorage.getItem("mdxserve.api-explorer.shape-view")).toBe('"schema"');

		act(() => root.unmount());
		root = createRoot(host);
		await show("compared");
		await press(button(/GET\s*\/photos\s*List photos/));
		expect(host.textContent).not.toContain("interface ListPhotosParams");
		expect(byText("cursor")).toBeTruthy();
	});

	it("opens its menus on the page body, so nothing in the explorer draws over them", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		await press(button(/^View as$/));
		const menu = document.body.querySelector('[role="menu"]');
		expect(menu).toBeTruthy();
		expect(host.contains(menu)).toBe(false);
	});

	it("closes the difference card on a second press of the counts, and on a press elsewhere", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		const counts = () => button(/^Differences from the before spec:/);
		const card = () => document.body.querySelector('[role="dialog"]');
		await press(counts());
		expect(card()).toBeTruthy();
		await press(counts());
		expect(card()).toBeNull();

		await press(counts());
		expect(card()).toBeTruthy();
		await act(async () => {
			document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		});
		expect(card()).toBeNull();
	});

	it("hides every note beside a line with Compatibility notes off, and keeps the marks", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		await press(button(/GET\s*\/photos\s*List photos/));
		expect(host.textContent).toContain("≤ 100 → ≤ 200");
		expect(host.textContent).toContain("needs the new server");
		await press(button(/^Compatibility notes$/));
		expect(host.textContent).not.toContain("≤ 100 → ≤ 200");
		expect(host.textContent).not.toContain("needs the new server");
		expect(host.querySelector('[aria-label="Changed"]')).toBeTruthy();
		expect(localStorage.getItem("mdxserve.api-explorer.compatibility-notes")).toBe("false");
	});

	it("marks a part the spec added to an operation both specs have", async () => {
		if (photoResult.kind !== "ok") throw new Error("the fixture is an answer");
		const key = "GET /albums";
		const at = { operation: key, part: "parameters" as const };
		answers.set("compared", {
			...photoResult,
			spec: {
				...photoResult.spec,
				operations: photoResult.spec.operations.map((operation) =>
					operation.key === key
						? {
								...operation,
								parameters: {
									name: "ListAlbumsParams",
									root: object([field("limit", scalar("integer"), { place: "query" })]),
								},
							}
						: operation,
				),
			},
			differences: [
				...(photoResult.differences ?? []),
				{
					id: "limit added",
					at,
					trail: ["limit"],
					kind: "added",
					details: ["integer, optional"],
					inlineDetails: ["integer, optional"],
					breaksExistingClients: false,
					needsNewServer: true,
					reaches: [key],
				},
			],
			operations: (photoResult.operations ?? []).map((verdict) =>
				verdict.operation === key
					? { ...verdict, status: "changed", needsNewServer: true }
					: verdict,
			),
		});
		await show("compared");
		await press(button(/GET\s*\/albums\s*List albums/));
		const parameters = host.querySelector('[aria-label="Parameters, code"]');
		expect(parameters?.textContent).toContain("limit?: number;");
		expect(parameters?.querySelectorAll('[aria-label="Added"]')).toHaveLength(3);
		expect(parameters?.textContent).toContain("integer, optional");
	});

	it("calls the two specs old and new when they have one version", async () => {
		if (photoResult.kind !== "ok" || !photoResult.before) throw new Error("the fixture compares");
		const { version } = photoResult.spec;
		answers.set("compared", { ...photoResult, before: { ...photoResult.before, version } });
		await show("compared");
		await press(button(/^View as$/));
		await press(button(/^Compatibility chart$/));
		expect(host.textContent).toContain("Client old · server new");
		expect(host.textContent).toContain("Client new · server old");
		expect(host.textContent).not.toContain(`Client ${version} · server ${version}`);
		await press(button(/^View as$/));
		await press(button(/^Release notes$/));
		expect(host.textContent).toContain(
			"A client built for the before spec fails against this spec.",
		);
		expect(host.textContent).not.toContain(`fails against ${version}`);
	});

	it("names the language menu by its language, and has no Copy button", async () => {
		answers.set("compared", photoResult);
		await show("compared");
		await press(button(/GET\s*\/photos\s*List photos/));
		expect(button(/^Language: TypeScript$/)).toBeTruthy();
		expect(button(/^Copy$/)).toBeUndefined();
	});

	describe("an operation's responses, as an accordion", () => {
		/** The response rows that open, as buttons named by status, description and mark. */
		const responseRows = () =>
			[...host.querySelectorAll<HTMLElement>("button[aria-expanded]")].filter((element) =>
				/^\d/.test(element.getAttribute("aria-label") ?? ""),
			);
		const responseRow = (status: string) =>
			responseRows().find((element) =>
				element.getAttribute("aria-label")!.startsWith(`${status},`),
			);
		const expanded = () =>
			responseRows()
				.filter((element) => element.getAttribute("aria-expanded") === "true")
				.map((element) => element.getAttribute("aria-label")!.split(",")[0]);
		const viewer = (status: string) =>
			host.querySelector(`[aria-label="${status} response body, code"]`);
		const openReadPhoto = () => press(button(/GET\s*\/photos\/\{photoId\}\s*Read a photo/));

		beforeEach(() => {
			answers.set("responses", photoResultResponses);
		});

		it("lists the 2xx responses first, each with its description and what changed", async () => {
			await show("responses");
			await openReadPhoto();
			expect(responseRows().map((element) => element.getAttribute("aria-label"))).toEqual([
				"200, The photo., Changed",
				"404, No photo has this id.",
				"500, The store is down., Removed",
			]);
			expect(host.querySelector('[role="tablist"][aria-label="Responses"]')).toBeNull();
			expect(byText("Added")).toBeTruthy();
			expect(byText("Removed")).toBeTruthy();
		});

		it("draws a response with no body as a row that cannot open", async () => {
			await show("responses");
			await openReadPhoto();
			const status = byText("410");
			expect(status).toBeTruthy();
			expect(status!.closest("button")).toBeNull();
			expect(byText("The photo was deleted.")).toBeTruthy();
			expect(responseRow("410")).toBeUndefined();
		});

		it("opens the first response with a body, and one at a time", async () => {
			await show("responses");
			await openReadPhoto();
			expect(expanded()).toEqual(["200"]);
			expect(viewer("200")).toBeTruthy();

			await press(responseRow("404"));
			expect(expanded()).toEqual(["404"]);
			expect(viewer("200")).toBeNull();
			expect(viewer("404")).toBeTruthy();
			// The open row's bar holds the viewer's controls.
			expect(
				responseRow("404")!.parentElement?.querySelector('[aria-label="Show as"]'),
			).toBeTruthy();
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
		const typeRow = (name: string) =>
			document.getElementById(`~api-types-type-${name}`) as HTMLElement | null;
		const typeDetail = (name: string) => document.getElementById(`~api-types-type-${name}~detail`);
		const operationDetail = (id: string) => document.getElementById(`~api-types-${id}~detail`);
		const filterField = () =>
			host.querySelector<HTMLInputElement>('input[aria-label="Filter operations and types"]')!;
		async function filter(text: string) {
			await act(async () => {
				const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
				setValue.call(filterField(), text);
				filterField().dispatchEvent(new Event("input", { bubbles: true }));
			});
		}
		let scrolled: HTMLElement[];

		beforeEach(() => {
			scrolled = [];
			Element.prototype.scrollIntoView = function scrollIntoView(this: HTMLElement) {
				scrolled.push(this);
			};
		});

		afterEach(() => {
			delete (Element.prototype as Partial<Element>).scrollIntoView;
		});

		it("draws a Types group after the last operation, one row per declared type", async () => {
			answers.set("types", photoResultAlone);
			await show("types");
			const heading = [...host.querySelectorAll('[role="heading"]')].find(
				(element) => element.textContent === "Types",
			);
			expect(heading).toBeTruthy();
			const lastOperation = button(/POST\s*\/albums\s*Create an album/)!;
			expect(
				lastOperation.compareDocumentPosition(heading!) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			expect(typeRow("Photo")?.textContent).toBe("Photo9 fields");
			expect(typeRow("Thumbnail")).toBeNull();
		});

		it("opens a type to its description, its shape and the operations that use it", async () => {
			answers.set("types", photoResultAlone);
			await show("types");
			await press(typeRow("Photo"));
			const detail = typeDetail("Photo")!;
			expect(detail.textContent).toContain("A stored photo, with a signed URL per variant.");
			expect(detail.querySelector('[aria-label="Photo type, code"]')?.textContent).toContain(
				"interface Photo {",
			);
			expect(detail.textContent).toContain("Used by");
			expect(
				[...detail.querySelectorAll('[role="link"]')].map((chip) =>
					chip.getAttribute("aria-label"),
				),
			).toEqual([
				"Open POST /uploads/{uploadId}/complete (200) in the API explorer",
				"Open POST /photos (201) in the API explorer",
				"Open GET /photos/{photoId} (200) in the API explorer",
				"Open PATCH /photos/{photoId} (200) in the API explorer",
			]);
			// Its own name is no link; the types it uses are.
			expect(button(/^Go to type Photo$/)).toBeUndefined();
			expect(button(/^Go to type Variant$/)).toBeTruthy();
		});

		it("opens and scrolls to an operation from a Used by chip", async () => {
			answers.set("types", photoResultAlone);
			await show("types");
			await press(typeRow("Photo"));
			await press(host.querySelector('[aria-label="Open POST /photos (201) in the API explorer"]'));
			expect(operationDetail("POST-photos")).toBeTruthy();
			expect(scrolled.map((element) => element.id)).toEqual(["~api-types-POST-photos"]);
		});

		it("opens a type from its name in the Code view, clearing a filter that hides it", async () => {
			answers.set("types", photoResultAlone);
			await show("types");
			// "albums" matches the path /albums, not the type Album.
			await filter("albums");
			expect(typeRow("Album")).toBeNull();
			await press(button(/GET\s*\/albums\s*List albums/));
			// A real button inside the line, so it takes focus and answers Enter and Space.
			expect(button(/^Go to type Album$/)?.tagName).toBe("BUTTON");
			await press(button(/^Go to type Album$/));
			expect(filterField().value).toBe("");
			expect(typeDetail("Album")).toBeTruthy();
			expect(scrolled.map((element) => element.id)).toEqual(["~api-types-type-Album"]);
			expect(document.activeElement).toBe(typeRow("Album"));
		});

		it("makes a type name a link in the Schema view, but not in the Example view", async () => {
			answers.set("types", photoResultAlone);
			await show("types");
			await press(button(/GET\s*\/photos\s*List photos/));
			await press(host.querySelector('[aria-label="Show as"]'));
			await press(button(/^Schema$/));
			expect(button(/^Go to type PhotoPage$/)).toBeUndefined();
			// The response's fields: items is a Photo[].
			expect(button(/^Go to type Photo$/)).toBeTruthy();
			await press(host.querySelector('[aria-label="Show as"]'));
			await press(button(/^Example$/));
			expect(button(/^Go to type /)).toBeUndefined();
			await press(host.querySelector('[aria-label="Show as"]'));
			await press(button(/^Schema$/));
			await press(button(/^Go to type Photo$/));
			expect(typeDetail("Photo")).toBeTruthy();
		});

		it("filters the types by name and by Changed only, and turns Changed only off to show a type", async () => {
			answers.set("types", photoResult);
			await show("types");
			// Changed only is on: an unchanged type is hidden, an added, removed or changed one shown.
			expect(typeRow("Error")).toBeNull();
			expect(typeRow("Photo")?.textContent).toContain("Changed");
			expect(typeRow("Variant")?.textContent).toContain("Added");
			expect(typeRow("Thumbnail")?.textContent).toContain("Removed");
			await filter("page");
			expect(typeRow("PhotoPage")).toBeTruthy();
			expect(typeRow("Photo")).toBeNull();
			await filter("");

			await press(button(/POST\s*\/photos\s*Upload a photo in one request/));
			await press(
				[...host.querySelectorAll<HTMLElement>("button[aria-expanded]")].find((element) =>
					element.getAttribute("aria-label")?.startsWith("413,"),
				),
			);
			await press(button(/^Go to type Error$/));
			expect(button(/^Changed only$/)?.getAttribute("aria-pressed")).toBe("false");
			expect(typeDetail("Error")).toBeTruthy();
		});

		it("keeps counting operations alone in the header", async () => {
			answers.set("types", photoResult);
			await show("types");
			expect(button(/^Differences from the before spec:/)?.getAttribute("aria-label")).toBe(
				// The fixture's types differ too (two changed, four added, one removed): none is counted.
				"Differences from the before spec: 5 operations added, 1 operation removed, 4 operations changed",
			);
		});
	});

	describe("a code interface", () => {
		const methodRow = (pattern: RegExp) =>
			[...host.querySelectorAll<HTMLElement>("button[aria-expanded]")].find((element) =>
				pattern.test(element.textContent ?? ""),
			);
		const openInvite = () => press(methodRow(/^invite\(team_id, email, role\) → Invite/));

		it("groups methods by service with its kind, and draws no HTTP method, path or status", async () => {
			answers.set("code", invitesAlone);
			await show("code");
			const headings = [...host.querySelectorAll('[role="heading"][aria-level="3"]')].map(
				(element) => element.textContent,
			);
			expect(headings).toEqual(["Invites", "trait Mailer", "class InviteService", "Types"]);
			expect(methodRow(/^send\(to, subject, body\) → void/)).toBeTruthy();
			expect(methodRow(/^static normalize_email\(email\) → string/)).toBeTruthy();
			expect(methodRow(/^static new\(mailer\) → InviteServiceHandle/)).toBeTruthy();
			expect(host.textContent).not.toMatch(/POST|\/InviteService\/|application\/json/);
			expect(host.querySelector('[aria-label="Limit to services"]')).toBeTruthy();
		});

		it("opens a method to its signature, Input and the Result accordion of Returns and Throws", async () => {
			answers.set("code", invitesAlone);
			await show("code");
			await openInvite();
			const titles = [...host.querySelectorAll('[role="heading"][aria-level="4"]')].map(
				(element) => element.textContent,
			);
			expect(titles).toEqual(["Input", "Result"]);
			const signature = host.querySelector('[aria-label="Signature, TypeScript"]');
			expect(signature?.textContent).toContain("invite(");
			expect(signature?.textContent).toContain("role?: Role,");
			expect(signature?.textContent).toContain("): Invite;");
			expect(signature?.textContent).not.toMatch(/async|Promise/);
			// The type names in the signature are links to the Types section, as in the Code view.
			expect(signature?.querySelector('[aria-label="Go to type Invite"]')).toBeTruthy();
			expect(host.querySelector('[aria-label="Input, code"]')?.textContent).toContain(
				"team_id: number;",
			);
			const rows = [...host.querySelectorAll<HTMLElement>("button[aria-expanded]")]
				.map((element) => element.getAttribute("aria-label") ?? "")
				.filter((label) => /^(Returns|Throws)/.test(label));
			expect(rows).toEqual(["Returns, Invite", "Throws, InviteError", "Throws, MailError"]);
			expect(host.textContent).not.toMatch(/\bquery\b|\bdefault\b|200/);
		});

		it("writes the signature in the Code language and follows that setting", async () => {
			answers.set("code", invitesAlone);
			await show("code");
			await openInvite();
			await press(button(/^Language: TypeScript$/));
			await press(button(/^Python$/));
			const signature = host.querySelector('[aria-label="Signature, Python"]');
			expect(signature?.textContent).toContain("def invite(");
			expect(signature?.textContent).toContain("role: Role | None = None,");
			expect(localStorage.getItem("mdxserve.api-explorer.language")).toBe('"python"');
			expect(methodRow(/^invite\(team_id, email, role\) → Invite/)).toBeTruthy();
		});

		it("draws a changed signature as a line diff", async () => {
			answers.set("code", invitesResult);
			await show("code");
			await openInvite();
			const signature = host.querySelector('[aria-label="Signature, TypeScript"]');
			expect(signature?.querySelectorAll('[aria-label="Removed"]')).toHaveLength(1);
			expect(signature?.querySelectorAll('[aria-label="Added"]')).toHaveLength(1);
			expect(signature?.textContent).toContain("team_id: string,");
			expect(signature?.textContent).toContain("team_id: number,");
		});

		it("says callers and the implementation in its notes, Release notes and chart", async () => {
			answers.set("code", invitesResult);
			await show("code");
			expect(host.textContent).toContain("unchanged methods are hidden");
			await openInvite();
			expect(host.querySelector('[aria-label="breaks existing callers"]')).toBeTruthy();
			expect(host.querySelector('[aria-label="needs the new implementation"]')).toBeTruthy();
			await press(button(/^Show as$/));
			await press(button(/^Schema$/));
			expect(host.textContent).toContain("← breaks existing callers");
			expect(host.textContent).not.toMatch(/clients?\b|server\b/i);
			await press(button(/^View as$/));
			await press(button(/^Release notes$/));
			expect(host.textContent).toContain("Breaks existing callers");
			expect(host.textContent).toContain("Needs the new implementation");
			expect(host.textContent).toContain("Error MailError added");
			expect(
				host.querySelector('[aria-label="Open InviteService.revoke in the API explorer"]')
					?.textContent,
			).toBe("InviteService.revoke");
			await press(button(/^View as$/));
			await press(button(/^Compatibility chart$/));
			expect(host.textContent).toContain("Implementation ships first");
			expect(host.textContent).toContain("Callers ship first");
			expect(host.textContent).toContain("Caller 1 · implementation 2");
			expect(host.textContent).not.toMatch(/clients?\b|server\b/i);
		});
	});
});
