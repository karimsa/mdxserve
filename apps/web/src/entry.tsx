import { lazy, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { App } from "./App";
import { AppErrorBoundary } from "./AppErrorBoundary";
import { queryClient, trpcClient } from "./api";
import { ToastStack } from "./ui/Toast";
import { shellInfo, type Route } from "./router";
import { installFocusReporting } from "./live-update";
import { installStaleBuildReload } from "./stale-build";
import { isAuthRoute, type AuthRoute } from "./auth/page";
import { startBrowserSession } from "./auth/session";

// The pairing and "not paired" pages are their own chunk: a paired browser never loads them.
const AuthView = lazy(() => import("./auth/AuthView"));

function parseInitialRoute(): Route | AuthRoute {
	const fallback: Route = { kind: "notfound", path: location.pathname };
	const el = document.getElementById("__mdxserve_route");
	if (!el?.textContent) return fallback;
	const rootCount = Number.parseInt(el.dataset.rootCount ?? "", 10);
	if (Number.isFinite(rootCount)) shellInfo.rootCount = rootCount;
	shellInfo.sameMachine = el.dataset.sameMachine === "1";
	shellInfo.permissions = el.dataset.permissions === "restricted" ? "restricted" : "full";
	shellInfo.auth = el.dataset.auth === "open" ? "open" : "code";
	if (el.dataset.serverName) shellInfo.serverName = el.dataset.serverName;
	const secondsLeft = Number.parseInt(el.dataset.authSecondsLeft ?? "", 10);
	shellInfo.authSecondsLeft = Number.isFinite(secondsLeft) ? secondsLeft : null;
	const sessionLeft = Number.parseInt(el.dataset.sessionSecondsLeft ?? "", 10);
	shellInfo.sessionSecondsLeft = Number.isFinite(sessionLeft) ? sessionLeft : null;
	try {
		return JSON.parse(el.textContent) as Route | AuthRoute;
	} catch {
		return fallback;
	}
}

function main() {
	const rootEl = document.getElementById("root");
	if (!rootEl) return;

	// Reuse the root across HMR re-executions of this module (self-accepting
	// below) instead of calling createRoot twice on the same container.
	const globalWindow = window as Window & { __mdxserveRoot?: Root };
	const root = (globalWindow.__mdxserveRoot ??= createRoot(rootEl));
	const initialRoute = parseInitialRoute();

	if (isAuthRoute(initialRoute)) {
		root.render(
			<Suspense fallback={null}>
				<AuthView
					route={initialRoute}
					api={trpcClient}
					auth={shellInfo.auth}
					serverName={shellInfo.serverName}
				/>
			</Suspense>,
		);
		return;
	}

	startBrowserSession(shellInfo);
	root.render(
		<QueryClientProvider client={queryClient}>
			<MotionConfig reducedMotion="user">
				<AppErrorBoundary>
					<App initialRoute={initialRoute} />
				</AppErrorBoundary>
				<ToastStack />
			</MotionConfig>
		</QueryClientProvider>,
	);
}

installStaleBuildReload();
installFocusReporting();
main();

if (import.meta.hot) import.meta.hot.accept();
