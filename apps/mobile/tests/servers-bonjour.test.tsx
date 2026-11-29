import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, renderHook } from "@testing-library/react-native";
import * as fc from "fast-check";
import type { BonjourBrowserNative } from "../modules/bonjour-browser";
import { parseServices, useBonjour } from "../src/discovery/bonjour";

function fakeNative() {
	const listeners = new Map<string, (event: never) => void>();
	const calls: string[] = [];
	const native = {
		start: (type: string) => calls.push(`start ${type}`),
		stop: () => calls.push("stop"),
		addListener: (name: string, listener: (event: never) => void) => {
			listeners.set(name, listener);
			return { remove: () => listeners.delete(name) };
		},
	} as unknown as BonjourBrowserNative;
	const emit = (name: string, event: unknown) =>
		act(async () => (listeners.get(name) as ((value: unknown) => void) | undefined)?.(event));
	return { native, calls, listeners, emit };
}

describe("parseServices", () => {
	it("decodes the list and says what is wrong with one that does not decode", () => {
		expect(parseServices('[{"name":"box","txt":{"v":"1"}}]')).toEqual({
			kind: "ok",
			services: [{ name: "box", txt: { v: "1" } }],
		});
		expect(parseServices("{")).toEqual({
			kind: "error",
			message: "The browser sent something that is not JSON.",
		});
		expect(parseServices('[{"name":1}]').kind).toBe("error");
	});
});

beforeEach(() => {
	jest.useFakeTimers();
});

afterEach(() => {
	jest.useRealTimers();
});

/** The browse outlives the last screen by a second, for the next screen to take over. */
const afterLastScreen = () =>
	act(async () => {
		jest.advanceTimersByTime(1000);
	});

describe("useBonjour", () => {
	it("is unavailable without the native module (Expo Go)", async () => {
		const { result } = await renderHook(() => useBonjour(true, null));
		expect(result.current).toEqual({ kind: "unavailable" });
	});

	it("browses only while active, and stops when it turns inactive or unmounts (L2)", async () => {
		const fake = fakeNative();
		const { result, rerender, unmount } = await renderHook(
			({ active }: { active: boolean }) => useBonjour(active, fake.native),
			{ initialProps: { active: false } },
		);
		expect(result.current).toEqual({ kind: "idle", services: [] });
		expect(fake.calls).toEqual([]);
		await rerender({ active: true });
		expect(fake.calls).toEqual(["start _mdxserve._tcp"]);
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		await rerender({ active: false });
		await afterLastScreen();
		expect(fake.calls).toEqual(["start _mdxserve._tcp", "stop"]);
		expect(fake.listeners.size).toBe(0);
		await rerender({ active: true });
		await unmount();
		await afterLastScreen();
		expect(fake.calls.at(-1)).toBe("stop");
	});

	it("reports denial, failure with its message, and a list that does not decode", async () => {
		const fake = fakeNative();
		const { result } = await renderHook(() => useBonjour(true, fake.native));
		await fake.emit("onState", { state: "denied", message: "", code: -65570 });
		expect(result.current).toEqual({ kind: "denied" });
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		expect(result.current).toEqual({ kind: "browsing", services: [] });
		await fake.emit("onState", { state: "failed", message: "", code: -65563 });
		expect(result.current).toEqual({ kind: "failed", message: "error -65563" });
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		// A network change makes NWBrowser wait; what it found stays listed meanwhile.
		await fake.emit("onState", { state: "failed", message: "network changed", code: -65569 });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		await fake.emit("onServices", { services: "nope" });
		expect(result.current.kind).toBe("failed");
	});
});

describe("useBonjour shared between screens", () => {
	it("browses once for every screen that looks, stops after the last, and shows what was found when the next starts", async () => {
		const fake = fakeNative();
		const home = await renderHook(
			({ active }: { active: boolean }) => useBonjour(active, fake.native),
			{
				initialProps: { active: true },
			},
		);
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		const add = await renderHook(
			({ active }: { active: boolean }) => useBonjour(active, fake.native),
			{
				initialProps: { active: true },
			},
		);
		// The second screen sees what the first found at once, with no second browse.
		expect(add.result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		expect(fake.calls).toEqual(["start _mdxserve._tcp"]);
		await home.rerender({ active: false });
		await afterLastScreen();
		expect(fake.calls).toEqual(["start _mdxserve._tcp"]);
		await add.rerender({ active: false });
		await afterLastScreen();
		expect(fake.calls).toEqual(["start _mdxserve._tcp", "stop"]);
		// Looking again soon after starts with what was found, while browsing resumes.
		await add.rerender({ active: true });
		expect(add.result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		await add.unmount();
		await home.unmount();
	});
});

describe("useBonjour when the network fails, and when it succeeds with nothing", () => {
	it("keeps what it found through a failure, and shows an empty list once the browse is ready and finds nothing", async () => {
		const fake = fakeNative();
		const { result } = await renderHook(() => useBonjour(true, fake.native));
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		// Wi-Fi drops: NWBrowser waits, and may report the services gone meanwhile.
		await fake.emit("onState", { state: "failed", message: "network down", code: 50 });
		await fake.emit("onServices", { services: "[]" });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		// Ready again: what it reports now is the answer, even nothing.
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		await fake.emit("onServices", { services: "[]" });
		expect(result.current).toEqual({ kind: "browsing", services: [] });
	});

	it("drops the services that left while it was failing, once it is ready again with no new report", async () => {
		const fake = fakeNative();
		const { result } = await renderHook(() => useBonjour(true, fake.native));
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		await fake.emit("onState", { state: "failed", message: "network down", code: 50 });
		await fake.emit("onServices", { services: "[]" });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		// Ready again with nothing new to report: what it last reported is the answer.
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		expect(result.current).toEqual({ kind: "browsing", services: [] });
	});

	it("shows the failure when there was nothing to keep", async () => {
		const fake = fakeNative();
		const { result } = await renderHook(() => useBonjour(true, fake.native));
		await fake.emit("onState", { state: "failed", message: "network down", code: 50 });
		expect(result.current).toEqual({ kind: "failed", message: "network down" });
	});
});

describe("useBonjour when we stop looking", () => {
	it("keeps what it found while the screen is not looking, and shows it again when looking resumes", async () => {
		const fake = fakeNative();
		const { result, rerender } = await renderHook(
			({ active }: { active: boolean }) => useBonjour(active, fake.native),
			{ initialProps: { active: true } },
		);
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		// The app goes to the background (or the screen loses focus): we stop the browse.
		await rerender({ active: false });
		await afterLastScreen();
		expect(fake.calls.at(-1)).toBe("stop");
		expect(result.current).toEqual({ kind: "idle", services: [{ name: "box", txt: {} }] });
		await rerender({ active: true });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
	});

	it("never shows an empty list between two lists, whatever stops, starts and failures come between, unless a ready browse reports none", async () => {
		type Step =
			| { kind: "active"; value: boolean }
			| { kind: "report"; names: string[] }
			| { kind: "ready" }
			| { kind: "failed" };
		const step: fc.Arbitrary<Step> = fc.oneof(
			fc.record({ kind: fc.constant("active" as const), value: fc.boolean() }),
			fc.record({
				kind: fc.constant("report" as const),
				names: fc.subarray(["box", "mini", "studio"]),
			}),
			fc.constant({ kind: "ready" as const }),
			fc.constant({ kind: "failed" as const }),
		);
		await fc.assert(
			fc.asyncProperty(fc.array(step, { maxLength: 25 }), async (steps) => {
				const fake = fakeNative();
				const { result, rerender, unmount } = await renderHook(
					({ active }: { active: boolean }) => useBonjour(active, fake.native),
					{ initialProps: { active: true } },
				);
				let active = true;
				let ready = false;
				let shownNonEmpty = false;
				for (const next of steps) {
					let emptyAllowed = false;
					if (next.kind === "active") {
						// Only a stopped browse that starts again is not ready yet: a repeated "active"
						// changes nothing.
						const restarts = next.value && !active;
						active = next.value;
						await rerender({ active });
						if (!active) await afterLastScreen();
						if (restarts) ready = false;
					} else if (active && next.kind === "report") {
						await fake.emit("onServices", {
							services: JSON.stringify(next.names.map((name) => ({ name, txt: {} }))),
						});
						emptyAllowed = ready && next.names.length === 0;
					} else if (active && next.kind === "ready") {
						await fake.emit("onState", { state: "browsing", message: "", code: 0 });
						ready = true;
						emptyAllowed = true;
					} else if (active && next.kind === "failed") {
						await fake.emit("onState", { state: "failed", message: "down", code: 50 });
						ready = false;
					}
					const current = result.current;
					const services = "services" in current ? current.services : [];
					if (shownNonEmpty && services.length === 0) expect(emptyAllowed).toBe(true);
					if (services.length > 0) shownNonEmpty = true;
					else if (emptyAllowed) shownNonEmpty = false;
				}
				await unmount();
				await afterLastScreen();
			}),
			{
				numRuns: 100,
				// A repeated "active" while looking leaves a ready browse ready, so its empty report
				// is the answer.
				examples: [
					[
						[
							{ kind: "ready" },
							{ kind: "active", value: true },
							{ kind: "report", names: ["studio"] },
							{ kind: "report", names: [] },
						],
					],
				],
			},
		);
	});
});
