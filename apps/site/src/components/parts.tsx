import { useState, type ReactNode } from "react";
import { Link } from "../router";

export const GITHUB_URL = "https://github.com/karimsa/mdxserve";
export const APP_STORE_URL = "https://apps.apple.com/ca/app/mdxserve/id6840524669";
export const NPM_URL = "https://www.npmjs.com/package/@karimsa/mdxserve";
export const INSTALL_COMMAND = "npm install -g @karimsa/mdxserve";

/** Every section's column: the page's width, with a gutter that holds at a phone's width. */
export function Container({
	children,
	className = "",
	width = "max-w-[1120px]",
}: {
	children: ReactNode;
	className?: string;
	width?: string;
}) {
	return <div className={`mx-auto w-full px-5 sm:px-8 ${width} ${className}`}>{children}</div>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
	return (
		<div className="font-mono text-xs font-medium tracking-[0.09em] text-text-accent uppercase">
			{children}
		</div>
	);
}

/** A section's heading and the sentence under it. */
export function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<div className="flex max-w-[680px] flex-col gap-2.5">
			<h2 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.022em] text-text-heading sm:text-[32px]">
				{title}
			</h2>
			{children ? <p className="text-[17px] text-text-muted">{children}</p> : null}
		</div>
	);
}

const BUTTON =
	"inline-block rounded-lg px-5 py-3 text-[15px] leading-normal font-bold no-underline";
const PRIMARY = `${BUTTON} bg-surface-accent text-white hover:text-white`;
const SECONDARY = `${BUTTON} border border-border-strong bg-surface-card text-text-body hover:text-text-heading`;

export function ButtonLink({
	to,
	href,
	variant = "primary",
	className = "",
	children,
}: {
	to?: string;
	href?: string;
	variant?: "primary" | "secondary";
	className?: string;
	children: ReactNode;
}) {
	const classes = `${variant === "primary" ? PRIMARY : SECONDARY} ${className}`;
	return to !== undefined ? (
		<Link to={to} className={classes}>
			{children}
		</Link>
	) : (
		<a href={href} className={classes}>
			{children}
		</a>
	);
}

/** Copies `text` with the Clipboard API, or a hidden textarea where the page cannot use it. */
async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const field = document.createElement("textarea");
		field.value = text;
		field.setAttribute("readonly", "");
		field.style.position = "fixed";
		field.style.opacity = "0";
		document.body.appendChild(field);
		field.select();
		try {
			return document.execCommand("copy");
		} catch {
			return false;
		} finally {
			field.remove();
		}
	}
}

function CopyButton({ text }: { text: string }) {
	const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
	return (
		<button
			type="button"
			className="min-h-8 shrink-0 cursor-pointer rounded-md border border-n-700 bg-n-800 px-3 py-1.5 text-[13px] leading-none font-semibold text-n-50 hover:bg-n-700"
			onClick={() => {
				void copyText(text).then((copied) => {
					setState(copied ? "copied" : "failed");
					setTimeout(() => setState("idle"), 1800);
				});
			}}
		>
			<span aria-live="polite">
				{state === "copied" ? "Copied" : state === "failed" ? "Press Ctrl+C" : "Copy"}
			</span>
		</button>
	);
}

/** A terminal: always dark, in either theme, like the editor's code in a terminal. */
const TERMINAL = "rounded-[10px] border border-n-800 bg-n-950 font-mono text-n-50";

/** One shell command, with a button that copies it. */
export function CommandLine({ command }: { command: string }) {
	return (
		<div className={`flex items-center gap-3 px-4 py-3.5 text-sm ${TERMINAL}`}>
			<span aria-hidden="true" className="text-teal-300 select-none">
				$
			</span>
			<code className="min-w-0 flex-1 break-words">{command}</code>
			<CopyButton text={command} />
		</div>
	);
}

/** One line of a terminal's transcript. */
export type TerminalLine =
	| { kind: "command"; text: string }
	| { kind: "output"; text: string }
	| { kind: "answer"; question: string; answer: string };

/**
 * A terminal session: the commands it shows (and nothing else) are what the copy button copies.
 * A long line wraps, around the copy button on the first lines, so no command is ever cut off.
 */
export function Terminal({ lines }: { lines: readonly TerminalLine[] }) {
	const commands = lines.flatMap((line) => (line.kind === "command" ? [line.text] : []));
	return (
		<div className={`flow-root px-[18px] py-4 text-[13.5px] leading-[1.7] ${TERMINAL}`}>
			<div className="float-right -mt-1 -mr-1.5 ml-3">
				<CopyButton text={commands.join("\n")} />
			</div>
			<pre className="break-words whitespace-pre-wrap text-n-300">
				{lines.map((line, index) => (
					<div key={index}>
						{line.kind === "command" ? (
							<>
								<span aria-hidden="true" className="text-teal-300 select-none">
									${" "}
								</span>
								<span className="text-n-50">{line.text}</span>
							</>
						) : line.kind === "answer" ? (
							<>
								{line.question} <span className="text-n-50">{line.answer}</span>
							</>
						) : (
							line.text
						)}
					</div>
				))}
			</pre>
		</div>
	);
}

export function Wordmark() {
	return (
		<span className="text-[17px] font-extrabold tracking-[-0.01em] text-text-heading">
			mdx<span className="font-medium text-text-accent">serve</span>
		</span>
	);
}

/** The logo, which keeps its own colours in both themes. */
export function Logo() {
	return (
		<svg
			aria-hidden="true"
			width="28"
			height="28"
			viewBox="0 0 64 64"
			fill="none"
			strokeWidth="4.5"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<rect width="64" height="64" rx="14" fill="#0c1a2b" />
			<path d="M26 14l-4 36M40 14l-4 36M14 26h34" stroke="#f3f4f6" />
			<path d="M12 40h40M46 34l6 6-6 6" stroke="#5eb8b0" />
		</svg>
	);
}

/** A command or flag inside a sentence. */
export function InlineCode({ children }: { children: ReactNode }) {
	return (
		<code className="rounded bg-code-bg-inline px-[5px] py-px font-mono text-[0.85em] text-text-heading">
			{children}
		</code>
	);
}
