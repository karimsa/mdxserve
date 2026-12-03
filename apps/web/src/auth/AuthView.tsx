import { useEffect, useState, type ReactNode } from "react";
import { isTRPCClientError } from "@trpc/client";
import { buildAppPairUrl, readPairQuery } from "@mdxserve/shared/pairing";
import type { TRPCClient } from "@trpc/client";
// Type-only: see the comment in apps/web/src/api.ts.
import type { AppRouter } from "@karimsa/mdxserve/src/api/router";
import type { AuthMode } from "@mdxserve/shared/auth-mode";
import type { AuthRoute } from "./page";
import { hasPairedRecord, safeNext, writePairedRecord } from "./paired-record";

/** The procedures these pages call. The entry hands over the app's client. */
type AuthApi = Pick<TRPCClient<AppRouter>, "redeemPairing" | "refreshSession" | "getServerInfo">;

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
	| { kind: "choose"; code: string; next: string; app: "not-asked" | "opening" | "did-not-open" }
	/** The app opened with the code: it is the app's to spend, not this page's. */
	| { kind: "in-app" }
	| { kind: "paired"; serverName: string; next: string }
	| { kind: "failed"; title: string; detail: ReactNode; retry?: () => Promise<PairState> };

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
	if (code === "TOO_MANY_REQUESTS") {
		const full = isTRPCClientError(error) && error.message.startsWith("This server has 32");
		return full
			? {
					kind: "failed",
					title: "This server has too many paired devices",
					detail: (
						<>
							At its computer, unpair some with <Command>mdxserve devices unpair</Command>.
						</>
					),
				}
			: {
					kind: "failed",
					title: "Too many pairings from here",
					detail: "Wait a minute, then try again.",
				};
	}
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
					Run <Command>mdxserve devices pair</Command> again.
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
					Run <Command>mdxserve devices pair</Command> on the computer that runs it.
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

/** Pair this browser, with the pairing code of a `code` server and none for an `open` one. */
function redeem(api: AuthApi, code: string | undefined, next: string): Promise<PairState> {
	return api.redeemPairing.mutate({ ...(code ? { code } : {}), respondWith: "cookie" }).then(
		(answer): PairState => {
			writePairedRecord(answer.serverId);
			return { kind: "paired", serverName: answer.serverName, next };
		},
		(error: unknown): PairState => {
			const failed = failure(error);
			// An open server's refusals are worth another try; a spent or wrong code is not.
			return failed.kind === "failed" && code === undefined
				? { ...failed, retry: () => redeem(api, code, next) }
				: failed;
		},
	);
}

function readLink(api: AuthApi, auth: AuthMode): Promise<PairState> {
	const code = readPairQuery(location.search);
	const next = safeNext(location.search);
	// Before any request: the code leaves the address bar and the history entry. It stays in
	// memory only, so a reload finds no code.
	history.replaceState(null, "", "/pair");
	// An open server has no code to hand over, so there is nothing to choose: pair at once,
	// whatever device this is. A code in the address is ignored.
	if (auth === "open") return redeem(api, undefined, next);
	if (!code) {
		return Promise.resolve({
			kind: "failed",
			title: "This pairing link is incomplete",
			detail: (
				<>
					Run <Command>mdxserve devices pair</Command> on the computer and open the new link.
				</>
			),
		});
	}
	if (offersApp()) return Promise.resolve({ kind: "choose", code, next, app: "not-asked" });
	return redeem(api, code, next);
}

/** How long the page waits to go to the background once the app was asked to open. */
const APP_OPENS_WITHIN_MS = 2000;

function PairView({ api, auth, serverName }: { api: AuthApi; auth: AuthMode; serverName: string }) {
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
		const { next } = state;
		const timer = setTimeout(() => location.replace(next), CONTINUE_AFTER_MS);
		return () => clearTimeout(timer);
	}, [state]);

	if (state.kind === "working") {
		return <Frame title={auth === "open" ? `Pairing with ${serverName}…` : "Pairing…"} />;
	}
	if (state.kind === "choose") {
		const { code, next } = state;
		return (
			<Frame title="Pair this phone">
				<Line>Pair the mdxserve app, or this browser.</Line>
				<NotEncrypted />
				<button
					type="button"
					className="min-h-11 rounded-xl bg-surface-accent px-4 py-3 font-sans font-semibold text-[length:var(--size-md)] text-white"
					onClick={() => {
						setState({ kind: "choose", code, next, app: "opening" });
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
						void redeem(api, code, next).then(setState);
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
	if (state.kind === "paired") {
		const { next } = state;
		return (
			<Frame title={`Paired with ${state.serverName}`}>
				<ActionButton onClick={() => location.replace(next)}>Continue</ActionButton>
			</Frame>
		);
	}
	const { retry } = state;
	return (
		<Frame title={state.title}>
			<Line>{state.detail}</Line>
			{retry === undefined ? null : (
				<ActionButton
					onClick={() => {
						setState({ kind: "working" });
						void retry().then(setState);
					}}
				>
					Try again
				</ActionButton>
			)}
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

/** Where `/pair` should return this browser: the page it asked for. */
function pairingPath(): string {
	return `/pair?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
}

/** The server's id, which names this browser's pairing record; undefined when it did not answer. */
function serverIdOf(api: AuthApi): Promise<string | undefined> {
	return api.getServerInfo.query().then(
		(info) => info.id,
		() => undefined,
	);
}

type LockedState =
	| { kind: "checking" }
	/** A `code` server this browser never paired with. */
	| { kind: "unpaired" }
	/** This browser's pairing ended. */
	| { kind: "ended" };

/** The page's one button. */
function ActionButton({ onClick, children }: { onClick: () => void; children: string }) {
	return (
		<button
			type="button"
			className="min-h-11 self-start rounded-xl bg-surface-accent px-4 py-3 font-sans font-semibold text-[length:var(--size-md)] text-white"
			onClick={onClick}
		>
			{children}
		</button>
	);
}

function LockedView({
	api,
	auth,
	serverName,
}: {
	api: AuthApi;
	auth: AuthMode;
	serverName: string;
}) {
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
			async (error: unknown) => {
				// A pairing ended, whatever ended it: the server says the refresh token this browser
				// sent belongs to one, or this browser has a record of pairing with this server.
				const said = isTRPCClientError(error) && error.message.startsWith("This pairing has ended");
				const serverId = await serverIdOf(api);
				const paired = said || (serverId !== undefined && hasPairedRecord(serverId));
				// First contact with an open server: pair on our own, once. A browser that has paired
				// before never does (U10), and one that cannot tell which server this is waits too.
				if (auth === "open" && !paired && serverId !== undefined) {
					location.replace(pairingPath());
					return;
				}
				setState({ kind: paired || auth === "open" ? "ended" : "unpaired" });
			},
		);
	}, [api, auth]);

	if (state.kind === "checking") return <Frame title={`Opening ${serverName}…`} />;
	if (auth === "open") {
		return (
			<Frame title={`This browser was unpaired from ${serverName}`}>
				<Line>Its pairing ended. Pair again to keep reading.</Line>
				<NotEncrypted />
				<ActionButton onClick={() => location.assign(pairingPath())}>Pair again</ActionButton>
			</Frame>
		);
	}
	return (
		<Frame
			title={
				state.kind === "ended"
					? "Pair again at your computer"
					: `This browser is not paired with ${serverName}`
			}
		>
			<Line>
				On that computer run <Command>mdxserve devices pair --open</Command> to pair its browser, or{" "}
				<Command>mdxserve devices pair</Command> and open the link it prints on this device.
			</Line>
			<NotEncrypted />
		</Frame>
	);
}

/** The page for a shell route: the pairing page, or the "not paired" page. */
export default function AuthView({
	route,
	api,
	auth,
	serverName,
}: {
	route: AuthRoute;
	api: AuthApi;
	/** The shell's `data-auth`. */
	auth: AuthMode;
	/** The shell's `data-server-name`. */
	serverName: string;
}) {
	return route.kind === "pair" ? (
		<PairView api={api} auth={auth} serverName={serverName} />
	) : (
		<LockedView api={api} auth={auth} serverName={serverName} />
	);
}
