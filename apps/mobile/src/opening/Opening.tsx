import Constants from "expo-constants";
import * as SplashScreen from "expo-splash-screen";
import {
	Component,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Platform } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useServers } from "../servers/ServersProvider";
import { openingDuration, READY_TIMEOUT } from "./motion";
import { OpeningOverlay } from "./OpeningOverlay";

/**
 * Whether this launch showed the app's own launch screen (app.config.ts's splash), which the
 * opening takes over from: a development, TestFlight or App Store build. Expo Go shows its own
 * launch screen, and the tests none, so there the app opens without it. Compared as strings
 * (`ExecutionEnvironment.Bare` and `.Standalone`), which a mocked expo-constants still has.
 */
const ownLaunchScreen = ["bare", "standalone"].includes(String(Constants.executionEnvironment));

// Keep the launch screen up until the opening has drawn the same thing over it (expo-router
// would hide it as the first screen mounts), and hide it at once then, without iOS's fade.
if (ownLaunchScreen) {
	void SplashScreen.preventAutoHideAsync().catch(() => undefined);
	SplashScreen.setOptions({ fade: false });
}

/** Hides the launch screen; harmless when it is already gone or was never shown. */
function hideLaunchScreen() {
	try {
		SplashScreen.hide();
	} catch {
		// Nothing to hide.
	}
}

/** An opening to show: the cold start's, or a replay from About. */
interface Run {
	id: number;
	/** A replay starts at once; the cold start waits for the app to be ready. */
	replay: boolean;
}

/*
 * The opening showing now, if any. It lives with the JavaScript, not a component, so the cold
 * start's opening shows once per launch of the JavaScript and never on a resume, and About
 * can replay it from anywhere.
 */
let current: Run | undefined = ownLaunchScreen ? { id: 0, replay: false } : undefined;
const listeners = new Set<() => void>();

function setCurrent(run: Run | undefined) {
	current = run;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Plays the opening again over the app, as on a cold start (Settings → About, in a development build). */
export function replayOpening() {
	setCurrent({ id: (current?.id ?? 0) + 1, replay: true });
}

/** Ends one showing of the opening, and the launch screen with it if it is still up. */
function finish(id: number) {
	hideLaunchScreen();
	if (current?.id === id) setCurrent(undefined);
}

/**
 * The opening over the app: on a cold start of the app's own build, the launch screen's lockup,
 * which animates away once the app is ready, and again whenever About replays it. Render
 * it last in the root layout, inside ServersProvider, where readiness is read.
 */
export function Opening() {
	const run = useSyncExternalStore(subscribe, () => current);
	if (!run) return null;
	return (
		<OpeningBoundary key={run.id} onError={() => finish(run.id)}>
			<OpeningRun replay={run.replay} onDone={() => finish(run.id)} />
		</OpeningBoundary>
	);
}

/**
 * True once the app's first screen can show what it will show: the typefaces are loaded (the
 * root layout renders nothing before), the stored server list has been read, and two frames
 * have been drawn since, so the screen behind the opening is the real one.
 */
function useAppReady(): boolean {
	const { loaded } = useServers();
	const [ready, setReady] = useState(false);
	useEffect(() => {
		if (!loaded) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setReady(true));
		});
		return () => cancelAnimationFrame(frame);
	}, [loaded]);
	return ready;
}

/** One showing of the opening: hold until drawn and ready, animate away, then go. */
function OpeningRun({ replay, onDone }: { replay: boolean; onDone: () => void }) {
	const reducedMotion = useReducedMotion();
	const appReady = useAppReady();
	const [drawn, setDrawn] = useState(false);
	const playing = drawn && (replay || appReady);
	const done = useRef(onDone);
	useEffect(() => {
		done.current = onDone;
	});

	// Until it plays, the opening waits for the app no longer than READY_TIMEOUT; once it plays,
	// it goes when its animation ends.
	useEffect(() => {
		const timeout = setTimeout(
			() => done.current(),
			playing ? openingDuration(reducedMotion) : READY_TIMEOUT,
		);
		return () => clearTimeout(timeout);
	}, [playing, reducedMotion]);

	return (
		<OpeningOverlay
			playing={playing}
			reducedMotion={reducedMotion}
			// Android's launch screen shows the tile alone (app.config.ts); a replay has none before it.
			withWordmark={replay || Platform.OS !== "android"}
			onDrawn={() => {
				// The opening now covers the launch screen with the same picture: swap them.
				hideLaunchScreen();
				setDrawn(true);
			}}
		/>
	);
}

/** If the opening fails to render, it goes, and the launch screen with it. */
class OpeningBoundary extends Component<{ children: ReactNode; onError: () => void }> {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	componentDidCatch() {
		this.props.onError();
	}

	render() {
		return this.state.failed ? null : this.props.children;
	}
}
