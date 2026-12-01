import { useEffect, useState, type ReactNode } from "react";
import { Link, usePath } from "../router";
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

/** The same links twice over: in a row from `md` up, and in the menu below it. */
function NavLinks({ className }: { className: string }) {
	return (
		<>
			<Link to="/get-started" className={className}>
				Get started
			</Link>
			<Link to="/#phone" className={className}>
				iPhone app
			</Link>
			<Link to="/privacy" className={className}>
				Privacy
			</Link>
			<a href={GITHUB_URL} className={className}>
				GitHub
			</a>
		</>
	);
}

function MenuButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
	return (
		<button
			type="button"
			className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-border-default bg-surface-card text-text-muted hover:text-text-heading md:hidden"
			aria-label={open ? "Close menu" : "Open menu"}
			aria-expanded={open}
			aria-controls="site-menu"
			onClick={onToggle}
		>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				aria-hidden="true"
			>
				<path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
			</svg>
		</button>
	);
}

/**
 * One row at every width: the logo, then the links from `md` up, then the theme toggle. Below
 * `md` the links move into a menu the last button opens, so the bar never wraps.
 */
function Header() {
	const path = usePath();
	const [menuOpen, setMenuOpen] = useState(false);

	useEffect(() => {
		setMenuOpen(false);
	}, [path]);

	return (
		<header className="border-b border-border-default bg-surface-page">
			<Container className="flex items-center gap-3 py-3.5 md:gap-6">
				<Link
					to="/"
					className="flex min-w-0 flex-1 items-center gap-2.5 no-underline"
					aria-label="mdxserve home"
				>
					<Logo />
					<Wordmark />
				</Link>
				<nav aria-label="Site" className="hidden items-center gap-6 md:flex">
					<NavLinks className={NAV_LINK} />
				</nav>
				<ThemeToggle />
				<MenuButton open={menuOpen} onToggle={() => setMenuOpen((open) => !open)} />
			</Container>
			{menuOpen ? (
				<nav
					id="site-menu"
					aria-label="Site"
					className="border-t border-border-subtle md:hidden"
					onClick={() => setMenuOpen(false)}
				>
					<Container className="flex flex-col py-2">
						<NavLinks className={`${NAV_LINK} flex min-h-11 items-center text-base`} />
					</Container>
				</nav>
			) : null}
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
