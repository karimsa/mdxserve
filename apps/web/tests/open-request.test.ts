// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pushToast = vi.hoisted(() => vi.fn());
vi.mock("../src/ui/Toast", () => ({ pushToast }));

import { handleOpenRequest, openRequestAction } from "../src/open-request";
import { installFocusReporting } from "../src/live-update";

const reportFocus = vi.hoisted(() => vi.fn());
vi.mock("@mdxserve/client/live-update", () => ({ createLiveUpdates: () => ({ reportFocus }) }));

const PATH = "/Users/me/docs/plan.md";

describe("openRequestAction", () => {
	it("navigates unless there are unsaved edits", () => {
		expect(openRequestAction(false)).toBe("navigate");
		expect(openRequestAction(true)).toBe("ask");
	});
});

describe("handleOpenRequest", () => {
	beforeEach(() => pushToast.mockClear());
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("navigates and answers opened with no unsaved edits", async () => {
		const navigate = vi.fn();
		await expect(handleOpenRequest(PATH, navigate, document)).resolves.toBe("opened");
		expect(navigate).toHaveBeenCalledWith(PATH);
		expect(pushToast).not.toHaveBeenCalled();
	});

	it("keeps a # in a file name part of the path", async () => {
		const navigate = vi.fn();
		await handleOpenRequest("/Users/me/docs/My Plan #2.md", navigate, document);
		expect(navigate).toHaveBeenCalledWith("/Users/me/docs/My%20Plan%20%232.md");
	});

	it("asks, without navigating, when a draft is typed", async () => {
		document.body.innerHTML = "<textarea>draft</textarea>";
		const navigate = vi.fn();
		await expect(handleOpenRequest(PATH, navigate, document)).resolves.toBe("asked");
		expect(navigate).not.toHaveBeenCalled();
		const toast = pushToast.mock.calls[0][0];
		expect(toast.text).toBe("Open plan.md?");
		toast.action.onClick();
		expect(navigate).toHaveBeenCalledWith(PATH);
	});
});

describe("installFocusReporting", () => {
	it("reports focus when the window is focused or becomes visible", () => {
		installFocusReporting();
		window.dispatchEvent(new Event("focus"));
		expect(reportFocus).toHaveBeenCalledTimes(1);
		document.dispatchEvent(new Event("visibilitychange"));
		expect(reportFocus).toHaveBeenCalledTimes(2);
		vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
		document.dispatchEvent(new Event("visibilitychange"));
		expect(reportFocus).toHaveBeenCalledTimes(2);
	});
});
