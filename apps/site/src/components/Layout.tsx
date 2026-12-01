import type { ReactNode } from "react";
import { Link } from "../router";
import { setTheme, useTheme } from "../theme";
import { Container, GITHUB_URL, Logo, NPM_URL, Wordmark } from "./parts";

function ThemeToggle() {
	const theme = useTheme();
	const next = theme === "dark" ? "light" : "dark";
	return (
		<button
			type="button"
			className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-border-default bg-surface-card text-text-muted hover:text-text-heading"
			aria-label={`Switch to ${next} theme`}
			title={`Switch to ${next} theme`}
			onClick={() => setTheme(next)}
		>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				{theme === "dark" ? (
					<>
						<circle cx="12" cy="12" r="4" />
						<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
					</>
				) : (
					<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
				)}
			</svg>
		</button>
	);
}

const NAV_LINK =
	"text-sm font-semibold text-text-muted no-underline hover:text-text-heading aria-[current=page]:font-bold aria-[current=page]:text-text-accent";

function Header() {
	return (
		<header className="border-b border-border-default bg-surface-page">
			<Container className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3.5">
				<Link
					to="/"
					className="flex flex-1 items-center gap-2.5 no-underline"
					aria-label="mdxserve home"
				>
					<Logo />
					<Wordmark />
				</Link>
				<nav aria-label="Site" className="flex flex-wrap items-center gap-x-6 gap-y-1">
					<Link to="/get-started" className={NAV_LINK}>
						Get started
					</Link>
					<Link to="/#phone" className={NAV_LINK}>
						iPhone app
					</Link>
					<Link to="/privacy" className={NAV_LINK}>
						Privacy
					</Link>
					<a href={GITHUB_URL} className={NAV_LINK}>
						GitHub
					</a>
				</nav>
				<ThemeToggle />
			</Container>
		</header>
	);
}

const FOOTER_LINK = "font-semibold text-text-muted no-underline hover:text-text-heading";

function Footer() {
	return (
		<footer className="border-t border-border-default bg-surface-page">
			<Container className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-7 pb-9 text-[13.5px] text-text-muted">
				<span className="min-w-60 flex-1">MIT license. Not affiliated with Tailscale Inc.</span>
				<a href={GITHUB_URL} className={FOOTER_LINK}>
					GitHub
				</a>
				<a href={NPM_URL} className={FOOTER_LINK}>
					npm
				</a>
				<Link to="/privacy" className={FOOTER_LINK}>
					Privacy
				</Link>
				<Link to="/support" className={FOOTER_LINK}>
					Support
				</Link>
			</Container>
		</footer>
	);
}

export function Layout({ children }: { children: ReactNode }) {
	return (
		<div className="flex min-h-screen flex-col bg-surface-page font-sans text-base leading-[1.6] text-text-body">
			<Header />
			<main className="flex-1">{children}</main>
			<Footer />
		</div>
	);
}
