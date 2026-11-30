import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, renderHook } from "@testing-library/react-native";
import { OrientationLock } from "expo-screen-orientation/build/ScreenOrientation.types";
import { useOrientationLock } from "../src/orientation-lock";

// The window's size, which a fold or a turn changes.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => {
	const { useSyncExternalStore } = jest.requireActual<typeof import("react")>("react");
	const listeners = new Set<() => void>();
	const window = { current: { width: 466, height: 678, scale: 3, fontScale: 1 } };
	return {
		__esModule: true,
		resize(width: number, height: number) {
			window.current = { ...window.current, width, height };
			listeners.forEach((notify) => notify());
		},
		default: () =>
			useSyncExternalStore(
				(notify: () => void) => {
					listeners.add(notify);
					return () => listeners.delete(notify);
				},
				() => window.current,
			),
	};
});
const { resize } = jest.requireMock<{ resize(width: number, height: number): void }>(
	"react-native/Libraries/Utilities/useWindowDimensions",
);

// expo-screen-orientation's native module, present in a build that has it.
const mockLockAsync = jest.fn(async (_lock: number) => {});
let mockModulePresent = true;
jest.mock("expo", () => ({
	...jest.requireActual<object>("expo"),
	requireOptionalNativeModule: (name: string) =>
		name === "ExpoScreenOrientation" && mockModulePresent ? { lockAsync: mockLockAsync } : null,
}));

const FOLDED = [466, 678] as const;
const UNFOLDED_PORTRAIT = [669, 951] as const;
const UNFOLDED_LANDSCAPE = [951, 669] as const;
const PHONE_LANDSCAPE = [932, 430] as const;

beforeEach(() => {
	jest.useFakeTimers();
	mockLockAsync.mockClear();
	mockModulePresent = true;
});

afterEach(() => {
	jest.useRealTimers();
});

async function settle() {
	await act(async () => jest.advanceTimersByTime(1000));
}

describe("the app's orientation lock", () => {
	it("locks a narrow display to portrait at once", async () => {
		resize(...FOLDED);
		await renderHook(() => useOrientationLock());
		expect(mockLockAsync).toHaveBeenCalledTimes(1);
		expect(mockLockAsync).toHaveBeenLastCalledWith(OrientationLock.PORTRAIT_UP);
	});

	it("lets a display wide in portrait turn, in portrait and in landscape", async () => {
		resize(...UNFOLDED_PORTRAIT);
		await renderHook(() => useOrientationLock());
		expect(mockLockAsync).toHaveBeenLastCalledWith(OrientationLock.DEFAULT);
		await act(async () => resize(...UNFOLDED_LANDSCAPE));
		await settle();
		// Turning keeps it unlocked: nothing more is asked.
		expect(mockLockAsync).toHaveBeenCalledTimes(1);
	});

	it("keeps a phone held in landscape locked to portrait: its shorter side is narrow", async () => {
		resize(...PHONE_LANDSCAPE);
		await renderHook(() => useOrientationLock());
		expect(mockLockAsync).toHaveBeenLastCalledWith(OrientationLock.PORTRAIT_UP);
	});

	it("follows a fold and an unfold once the size settles, without locking on the way", async () => {
		resize(...UNFOLDED_LANDSCAPE);
		await renderHook(() => useOrientationLock());
		expect(mockLockAsync).toHaveBeenCalledTimes(1);
		// Folding resizes the window more than once on its way; only the last size counts.
		await act(async () => resize(...FOLDED));
		await act(async () => resize(...UNFOLDED_LANDSCAPE));
		await act(async () => resize(...FOLDED));
		expect(mockLockAsync).toHaveBeenCalledTimes(1);
		await settle();
		expect(mockLockAsync).toHaveBeenCalledTimes(2);
		expect(mockLockAsync).toHaveBeenLastCalledWith(OrientationLock.PORTRAIT_UP);
		await act(async () => resize(...UNFOLDED_PORTRAIT));
		await settle();
		expect(mockLockAsync).toHaveBeenLastCalledWith(OrientationLock.DEFAULT);
	});

	it("does nothing without the native module (a build made before it)", async () => {
		mockModulePresent = false;
		resize(...FOLDED);
		await renderHook(() => useOrientationLock());
		await act(async () => resize(...UNFOLDED_LANDSCAPE));
		await settle();
		expect(mockLockAsync).not.toHaveBeenCalled();
	});
});
