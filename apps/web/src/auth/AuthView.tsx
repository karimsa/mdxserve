import { useEffect, useState, type ReactNode } from "react";
import { isTRPCClientError } from "@trpc/client";
import { buildAppPairUrl, readPairQuery } from "@mdxserve/shared/pairing";
import type { TRPCClient } from "@trpc/client";
// Type-only: see the comment in apps/web/src/api.ts.
import type { AppRouter } from "@karimsa/mdxserve/src/api/router";
import { SESSION_ENDED_KEY, type AuthRoute } from "./page";

/** The two procedures these pages call. The entry hands over the app's client. */
type AuthApi = Pick<TRPCClient<AppRouter>, "redeemPairing" | "refreshSession">;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** A second reload of the locked page this soon after the first means refreshing did not help. */
const RELOAD_GAP_MS = 10_000;
const RELOADED_AT_KEY = "mdxserve:locked-reloaded-at";
/** How long "Paired with …" shows before the page moves on. */
const CONTINUE_AFTER_MS = 1500;

function Frame({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<main className="mx-auto flex min-h-screen max-w-[40rem] flex-col justify-center gap-4 px-6 py-12">
			<h1 className="font-sans font-bold leading-[1.2] text-[length:var(--size-2xl)] text-text-heading">
				{title}
			</h1>
			{children}
		</main>
	);
}

function Line({ children }: { children: ReactNode }) {
	return (
		<p className="max-w-[52ch] font-sans leading-relaxed text-[length:var(--size-md)] text-text-muted">
			{children}
		</p>
	);
}

function Command({ children }: { children: string }) {
	return (
		<code className="rounded border border-code-border bg-code-bg px-1.5 py-0.5 font-mono text-[length:var(--size-sm)] text-code-fg">
			{children}
		</code>
	);
}

/** A plain-HTTP address that is not this computer: what is sent can be read on the way. */
function NotEncrypted() {
	if (location.protocol !== "http:" || LOOPBACK_HOSTS.has(location.hostname)) return null;
	return (
		<Line>
			Not encrypted: this address is plain HTTP, so another device on this network can read and
			change what is sent, including a pairing. Use the Tailscale https:// address when you can.
		</Line>
	);
}

type PairState =
	| { kind: "working" }
	/** On a device with the app: the code waits, in memory only, for the reader to choose. */
	| { kind: "choose"; code: string; app: "not-asked" | "opening" | "did-not-open" }
	/** The app opened with the code: it is the app's to spend, not this page's. */
	| { kind: "in-app" }
	| { kind: "paired"; serverName: string }
	| { kind: "failed"; title: string; detail: ReactNode }
	| { kind: "not-needed" };

/** Read the link once, even if the effect runs twice: the query is gone after the first run. */
let reading: Promise<PairState> | undefined;

/**
 * Whether this browser is on a device the mdxserve app runs on, so the page offers it: an
 * iPhone, iPod touch, or an iPad asking for mobile sites. An iPad asking for desktop sites
 * says "Macintosh", as a Mac does, and an Android phone has no app: both pair the browser at once.
 */
function offersApp(): boolean {
	return /\b(iPhone|iPod|iPad)\b/.test(navigator.userAgent);
}

function failure(error: unknown): PairState {
	const code = isTRPCClientError(error) ? error.data?.code : undefined;
	if (code === "CONFLICT") {
		return {
			kind: "failed",
			title: "This code was already used",
			detail: (
				<>
					If that was not you, run <Command>mdxserve devices unpair --all</Command> on the computer.
				</>
			),
		};
	}
	if (code === "PRECONDITION_FAILED") {
		return {
			kind: "failed",
			title: "This code has expired",
			detail: (
				<>
					Run <Command>mdxserve pair</Command> again.
				</>
			),
		};
	}
	if (code === "UNAUTHORIZED") {
		return {
			kind: "failed",
			title: "This pairing code is not valid for this server",
			detail: (
				<>
					Run <Command>mdxserve pair</Command> on the computer that runs it.
				</>
			),
		};
	}
	return {
		kind: "failed",
		title: "The server could not be reached",
		detail: "Check that it is running, then open the link again.",
	};
}

function redeem(api: AuthApi, code: string): Promise<PairState> {
	return api.redeemPairing
		.mutate({ code, respondWith: "cookie" })
		.then((answer): PairState => ({ kind: "paired", serverName: answer.serverName }), failure);
}

function readLink(api: AuthApi, auth: "jwt" | "none"): Promise<PairState> {
	if (auth !== "jwt") return Promise.resolve({ kind: "not-needed" });
	const code = readPairQuery(location.search);
	// Before any request: the code leaves the address bar and the history entry. It stays in
	// memory only, so a reload finds no code.
	history.replaceState(null, "", "/pair");
	if (!code) {
		return Promise.resolve({
			kind: "failed",
			title: "This pairing link is incomplete",
			detail: (
				<>
					Run <Command>mdxserve pair</Command> on the computer and open the new link.
				</>
			),
		});
	}
	if (offersApp()) return Promise.resolve({ kind: "choose", code, app: "not-asked" });
	return redeem(api, code);
}

/** How long the page waits to go to the background once the app was asked to open. */
const APP_OPENS_WITHIN_MS = 2000;

function PairView({ api, auth }: { api: AuthApi; auth: "jwt" | "none" }) {
	const [state, setState] = useState<PairState>({ kind: "working" });
	useEffect(() => {
		reading ??= readLink(api, auth);
		void reading.then(setState);
	}, [api, auth]);
	// The page went to the background soon after Open in app: the app opened and has the code.
	const opening = state.kind === "choose" && state.app === "opening";
	useEffect(() => {
		if (!opening) return;
		const left = () => {
			if (document.visibilityState === "hidden") setState({ kind: "in-app" });
		};
		document.addEventListener("visibilitychange", left);
		const timer = setTimeout(
			() =>
				setState((current) =>
					current.kind === "choose" ? { ...current, app: "did-not-open" } : current,
				),
			APP_OPENS_WITHIN_MS,
		);
		return () => {
			document.removeEventListener("visibilitychange", left);
			clearTimeout(timer);
		};
	}, [opening]);
	useEffect(() => {
		if (state.kind !== "paired") return;
		const timer = setTimeout(() => location.assign("/"), CONTINUE_AFTER_MS);
		return () => clearTimeout(timer);
	}, [state]);

	if (state.kind === "working") return <Frame title="Pairing…" />;
	if (state.kind === "choose") {
		const { code } = state;
		return (
			<Frame title="Pair this phone">
				<Line>Pair the mdxserve app, or this browser.</Line>
				<NotEncrypted />
				<button
					type="button"
					className="min-h-11 rounded-xl bg-surface-accent px-4 py-3 font-sans font-semibold text-[length:var(--size-md)] text-white"
					onClick={() => {
						setState({ kind: "choose", code, app: "opening" });
						// Only this page's own origin, never one read from a parameter.
						location.assign(buildAppPairUrl(location.origin, code));
					}}
				>
					Open in app
				</button>
				<a
					className="self-center px-4 py-3 font-sans font-semibold text-text-accent"
					href="/pair"
					onClick={(event) => {
						event.preventDefault();
						setState({ kind: "working" });
						void redeem(api, code).then(setState);
					}}
				>
					Continue on web
				</a>
				{state.app !== "did-not-open" ? null : (
					<Line>If the app did not open, it is not installed on this phone: continue on web.</Line>
				)}
			</Frame>
		);
	}
	if (state.kind === "in-app") {
		return (
			<Frame title="Continue in the mdxserve app">
				<Line>The app has the pairing code. You can close this tab.</Line>
			</Frame>
		);
	}
	if (state.kind === "not-needed") {
		return (
			<Frame title="This server needs no pairing">
				<a className="text-text-accent underline" href="/">
					Continue
				</a>
			</Frame>
		);
	}
	if (state.kind === "paired") {
		return (
			<Frame title={`Paired with ${state.serverName}`}>
				<a className="text-text-accent underline" href="/">
					Continue
				</a>
			</Frame>
		);
	}
	return (
		<Frame title={state.title}>
			<Line>{state.detail}</Line>
		</Frame>
	);
}

function reloadedRecently(): boolean {
	try {
		const at = Number.parseInt(sessionStorage.getItem(RELOADED_AT_KEY) ?? "", 10);
		return Number.isFinite(at) && Date.now() - at < RELOAD_GAP_MS;
	} catch {
		return false;
	}
}

function markReload(): void {
	try {
		sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
	} catch {
		// No storage: the page still reloads once, and shows the locked view if that fails.
	}
}

/** Whether this tab's session ended before this load, forgetting it once read. */
function takeSessionEnded(): boolean {
	try {
		const ended = sessionStorage.getItem(SESSION_ENDED_KEY) !== null;
		sessionStorage.removeItem(SESSION_ENDED_KEY);
		return ended;
	} catch {
		return false;
	}
}

type LockedState = { kind: "checking" } | { kind: "unpaired" } | { kind: "ended" };

function LockedView({ api, serverName }: { api: AuthApi; serverName: string }) {
	const [state, setState] = useState<LockedState>({ kind: "checking" });
	useEffect(() => {
		// The auth token may only have expired: one refresh from the refresh cookie, one reload.
		api.refreshSession.mutate({}).then(
			() => {
				if (reloadedRecently()) {
					setState({ kind: "ended" });
					return;
				}
				markReload();
				location.reload();
			},
			(error: unknown) => {
				// A pairing ended in this tab (the page's session found it), or the server says the
				// refresh token it was sent belongs to a pairing that ended.
				const ended =
					takeSessionEnded() ||
					(isTRPCClientError(error) && error.message.startsWith("This pairing has ended"));
				setState({ kind: ended ? "ended" : "unpaired" });
			},
		);
	}, [api]);

	if (state.kind === "checking") return <Frame title={`Opening ${serverName}…`} />;
	return (
		<Frame
			title={
				state.kind === "ended"
					? "Pair again at your computer"
					: `This browser is not paired with ${serverName}`
			}
		>
			<Line>
				On that computer run <Command>mdxserve pair --open</Command> to pair its browser, or{" "}
				<Command>mdxserve pair</Command> and open the link it prints on this device.
			</Line>
			<NotEncrypted />
		</Frame>
	);
}

/** The page for a shell route of auth mode jwt: the pairing page, or the "not paired" page. */
export default function AuthView({
	route,
	api,
	auth,
	serverName,
}: {
	route: AuthRoute;
	api: AuthApi;
	/** The shell's `data-auth`. */
	auth: "jwt" | "none";
	/** The shell's `data-server-name`. */
	serverName: string;
}) {
	return route.kind === "pair" ? (
		<PairView api={api} auth={auth} />
	) : (
		<LockedView api={api} serverName={serverName} />
	);
}
