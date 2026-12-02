import type { ReactNode } from "react";
import commentsShot from "../../../app-store/screenshots/comments.png";
import dataShot from "../../../app-store/screenshots/data.png";
import readerShot from "../../../app-store/screenshots/reader.png";
import { UploadChart, UploadDiagram, UploadTable } from "../components/Live";
import {
	APP_STORE_URL,
	ButtonLink,
	CommandLine,
	Container,
	Eyebrow,
	GITHUB_URL,
	INSTALL_COMMAND,
	SectionHeading,
} from "../components/parts";
import { ReaderShot } from "../components/ReaderShot";
import { UPLOAD_TABLE_MARKDOWN } from "../sample";
import { Link } from "../router";

const BAND = "border-y border-border-default bg-surface-sunken";
const CARD =
	"flex flex-col gap-2.5 rounded-[10px] border border-border-default bg-surface-card p-[22px]";
const CARD_TITLE = "text-lg font-bold text-text-heading";
const CARD_BODY = "text-[14.5px] text-text-muted";
const GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-5";

function Hero() {
	return (
		<Container className="flex flex-wrap items-center gap-x-14 gap-y-10 pt-12 pb-16 sm:pt-[72px] sm:pb-20">
			<div className="flex min-w-0 flex-[1_1_400px] flex-col gap-[22px]">
				<Eyebrow>Free and open source</Eyebrow>
				<h1 className="text-[38px] leading-[1.08] font-extrabold tracking-[-0.028em] text-text-heading sm:text-[46px] lg:text-[54px]">
					Review your agent's docs like a PR
				</h1>
				<p className="text-lg text-text-muted">
					A plan from a coding agent is easy to approve and hard to read. mdxserve lays it out for
					reading on your own computer. Comment on a line, your agent revises, and you resolve the
					thread.
				</p>
				<CommandLine command={INSTALL_COMMAND} />
				<div className="flex flex-wrap items-center gap-3">
					<ButtonLink to="/get-started">Get started</ButtonLink>
					<ButtonLink href={GITHUB_URL} variant="secondary">
						View on GitHub
					</ButtonLink>
				</div>
				<p className="text-[13.5px] text-text-muted">
					No account. No cloud. Your docs stay on your computer.
				</p>
			</div>
			<div className="min-w-0 flex-[1.25_1_520px] overflow-hidden rounded-xl border border-border-default bg-surface-card shadow-lg">
				<ReaderShot
					shot="hero-thread"
					alt="The plan in mdxserve with a comment thread open on the words the phone keeps the original on the device: a question and the agent's reply"
				/>
			</div>
		</Container>
	);
}

function Problem() {
	return (
		<div className={BAND}>
			<Container className="flex flex-col gap-8 py-14 sm:py-[72px]">
				<SectionHeading title="Easy to approve, hard to read">
					In a terminal, a table of measurements is a wall of pipes. So the plan gets a skim and a
					yes. Here is the same table in mdxserve: sort it and change its units.
				</SectionHeading>
				<div className="flex flex-wrap items-stretch gap-6">
					<div className="flex min-w-0 flex-[1_1_400px] flex-col gap-2.5">
						<div className="text-[13px] font-bold text-text-muted">What your agent wrote</div>
						<pre className="m-0 overflow-x-auto rounded-[10px] border border-n-800 bg-n-950 p-5 font-mono text-[12.5px] leading-[1.65] text-n-300">
							{UPLOAD_TABLE_MARKDOWN}
						</pre>
					</div>
					<div className="flex min-w-0 flex-[1.3_1_400px] flex-col gap-2.5">
						<div className="text-[13px] font-bold text-text-accent">
							What you read in mdxserve. Try it.
						</div>
						<div className="min-w-0">
							<UploadTable />
						</div>
					</div>
				</div>
			</Container>
		</div>
	);
}

function Diagram() {
	return (
		<Container className="flex flex-wrap items-center gap-x-14 gap-y-8 pt-14 pb-10 sm:pt-20">
			<div className="flex min-w-0 flex-[1_1_360px] flex-col gap-3">
				<h2 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.022em] text-text-heading sm:text-[32px]">
					See what your agent plans to build
				</h2>
				<p className="text-[17px] text-text-muted">
					Design docs, plans and notes from your computer, laid out for reading. Diagrams are drawn
					and open full screen. Code is highlighted. A table of contents follows you down the page.
				</p>
				<p className="text-[15px] text-text-muted">
					This is the reader's own diagram viewer. Zoom it, or switch to the source your agent
					wrote.
				</p>
			</div>
			<div className="min-w-0 flex-[1.2_1_460px]">
				<UploadDiagram />
			</div>
		</Container>
	);
}

const REVIEW_STEPS = [
	{
		title: "Comment on a line",
		body: "Select the words you doubt and say why. On a table, comment on the cell.",
	},
	{
		title: "Your agent revises",
		body: "Tell it to look at your comments. It edits the file and replies in the thread.",
	},
	{
		title: "You resolve the thread",
		body: "Iterate until the design holds up. Then approve, and what gets built is what you agreed to.",
	},
];

function Review() {
	return (
		<Container className="flex flex-col gap-7 pt-14 pb-10">
			<SectionHeading title="Review a doc like it's a PR">
				Comments are saved in the doc itself, where your agent can read them.
			</SectionHeading>
			<div className={GRID}>
				{REVIEW_STEPS.map((step, index) => (
					<div key={step.title} className={CARD}>
						<div className="font-mono text-xs font-medium text-text-accent">
							{String(index + 1).padStart(2, "0")}
						</div>
						<div className={CARD_TITLE}>{step.title}</div>
						<div className={CARD_BODY}>{step.body}</div>
					</div>
				))}
			</div>
		</Container>
	);
}

function Data() {
	return (
		<Container className="flex flex-col-reverse items-center gap-x-14 gap-y-8 pt-14 pb-16 sm:pb-20 lg:flex-row">
			<div className="w-full min-w-0 lg:flex-[1.3_1_480px]">
				<UploadChart />
			</div>
			<div className="flex min-w-0 flex-col gap-3 lg:flex-[1_1_340px]">
				<h2 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.022em] text-text-heading sm:text-[32px]">
					Read the data your way
				</h2>
				<p className="text-[17px] text-text-muted">
					See numbers as charts. Sort a table, filter it, switch bytes to megabytes, or copy a value
					in the unit you need. Your view changes and the doc stays as is.
				</p>
			</div>
		</Container>
	);
}

const PHONE_SHOTS = [
	{ src: readerShot, alt: "The app showing an agent's plan" },
	{ src: commentsShot, alt: "The app showing a comment thread with the agent's reply" },
	{ src: dataShot, alt: "The app showing a table cell's menu with units to copy" },
];

/** The phone section is dark in both themes, like the app's screenshots. */
function Phone() {
	return (
		<div id="phone" className="scroll-mt-4 bg-[#030712] text-[#d1d5db]">
			<Container className="flex flex-col items-center gap-10 pt-14 sm:pt-20">
				<div className="flex max-w-[640px] flex-col items-center gap-3 text-center">
					<h2 className="text-[28px] leading-[1.12] font-extrabold tracking-[-0.022em] !text-[#f9fafb] sm:text-4xl">
						The same review, wherever you are
					</h2>
					<p className="text-[17px] text-[#9ca3af]">
						The iPhone app connects directly to the server on your computer. Read the plan on the
						train and comment on a line before your agent starts.
					</p>
					<a
						href={APP_STORE_URL}
						className="mt-1.5 rounded-full border border-[#1f2937] bg-[#111827] px-4 py-1.5 text-sm font-semibold text-[#f9fafb] no-underline"
					>
						Available on the App Store
					</a>
				</div>
				<div className="grid max-h-[560px] w-full grid-cols-3 gap-3 overflow-hidden sm:gap-6">
					{PHONE_SHOTS.map((shot) => (
						<img
							key={shot.src}
							src={shot.src}
							alt={shot.alt}
							width={1206}
							height={2622}
							className="block h-auto w-full rounded-t-[18px]"
						/>
					))}
				</div>
			</Container>
		</div>
	);
}

const PRIVACY_POINTS = [
	{
		title: "Runs on your machine",
		body: "It listens only on your computer unless you say otherwise.",
	},
	{
		title: "Safe on a shared network",
		body: "Each paired device gets its own credentials, signed with a key that never leaves your computer and renewed automatically. Nobody else on your network can read your documents or write to your machine.",
	},
	{
		title: "Nothing collected",
		body: (
			<>
				No account, no analytics, no telemetry, no ads.{" "}
				<Link to="/privacy">Read the privacy policy</Link>.
			</>
		),
	},
] satisfies { title: string; body: ReactNode }[];

function Private() {
	return (
		<Container className="flex flex-col gap-7 pt-14 pb-14 sm:pt-20">
			<SectionHeading title="Your docs stay on your own computer">
				mdxserve is a server you run. There is no mdxserve cloud to send anything to.
			</SectionHeading>
			<div className={GRID}>
				{PRIVACY_POINTS.map((point) => (
					<div
						key={point.title}
						className="flex flex-col gap-1.5 border-t-2 border-border-accent pt-4"
					>
						<div className="text-[17px] font-bold text-text-heading">{point.title}</div>
						<div className={CARD_BODY}>{point.body}</div>
					</div>
				))}
			</div>
		</Container>
	);
}

const FIT_CARDS = [
	{
		title: "Your agent writes plans",
		body: "You review plans, design docs or reports from a coding agent, and want to comment on them the way you would on a pull request.",
		icon: (
			<>
				<path d="M4 5h16v11H9l-5 4z" />
				<path d="M8 9h8M8 12h5" />
			</>
		),
	},
	{
		title: "Your notes are Markdown",
		body: "You keep notes or project documents as files and want a better way to read them than an editor preview, with no documentation site to set up.",
		icon: (
			<>
				<path d="M6 3h9l4 4v14H6z" />
				<path d="M15 3v4h4M9 12h7M9 16h7" />
			</>
		),
	},
	{
		title: "Your docs are private",
		body: "You cannot put the work in someone else's cloud. Nothing here leaves your machine.",
		icon: (
			<>
				<rect x="5" y="11" width="14" height="9" rx="2" />
				<path d="M8 11V8a4 4 0 0 1 8 0v3" />
			</>
		),
	},
];

function Fit() {
	return (
		<div className={BAND}>
			<Container className="flex flex-col gap-7 py-14 sm:py-[72px]">
				<SectionHeading title="Is it a good fit?">
					mdxserve does one job. It is for you if any of these sounds like your week.
				</SectionHeading>
				<div className={GRID}>
					{FIT_CARDS.map((card) => (
						<div
							key={card.title}
							className="flex flex-col gap-2.5 rounded-xl border border-border-default bg-surface-card p-6"
						>
							<svg
								aria-hidden="true"
								width="28"
								height="28"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.8"
								strokeLinecap="round"
								strokeLinejoin="round"
								className="text-text-accent"
							>
								{card.icon}
							</svg>
							<div className={CARD_TITLE}>{card.title}</div>
							<div className={CARD_BODY}>{card.body}</div>
						</div>
					))}
				</div>
				<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-l-2 border-border-strong py-1 pl-4">
					<span className="text-[15px] font-bold text-text-heading">
						Not a static site generator.
					</span>
					<span className="text-[15px] text-text-muted">
						There are no custom themes, plugins or custom components, and a document cannot run code
						of its own.
					</span>
				</div>
			</Container>
		</div>
	);
}

const STEPS: { title: string; command: string; note: ReactNode }[] = [
	{ title: "Install", command: INSTALL_COMMAND, note: "Needs Node 22.14 or newer." },
	{
		title: "Run setup",
		command: "mdxserve setup",
		note: "Teaches your agent to write docs that render well, picks your folders and starts the server.",
	},
	{
		title: "Pair your browser",
		command: "mdxserve pair --open",
		note: (
			<>
				Opens a paired browser. Without <code className="font-mono text-[13px]">--open</code> it
				prints a QR code for your phone.
			</>
		),
	},
];

/** Three steps, always one under the other: a number, a line down to the next one, the command. */
function Steps() {
	return (
		<Container className="flex flex-col gap-6 py-14 sm:py-[72px]">
			<h2 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.022em] text-text-heading sm:text-[32px]">
				Up and running in three steps
			</h2>
			<ol className="m-0 flex max-w-[720px] list-none flex-col p-0">
				{STEPS.map((step, index) => {
					const last = index === STEPS.length - 1;
					return (
						<li key={step.title} className="flex gap-5">
							<div className="flex w-9 shrink-0 flex-col items-center">
								<span className="flex size-9 items-center justify-center rounded-full bg-surface-accent text-[15px] font-extrabold text-white">
									{index + 1}
								</span>
								{last ? null : (
									<span aria-hidden="true" className="w-0.5 flex-1 bg-border-strong" />
								)}
							</div>
							<div className={`flex min-w-0 flex-1 flex-col gap-2.5 ${last ? "pb-2" : "pb-8"}`}>
								<h3 className="text-[19px] leading-9 font-bold text-text-heading">{step.title}</h3>
								<CommandLine command={step.command} />
								<p className={CARD_BODY}>{step.note}</p>
							</div>
						</li>
					);
				})}
			</ol>
			<ButtonLink to="/get-started" className="self-start sm:ml-14">
				Follow the get started guide
			</ButtonLink>
		</Container>
	);
}

export function Home() {
	return (
		<>
			<Hero />
			<Problem />
			<Diagram />
			<Review />
			<Data />
			<Phone />
			<Private />
			<Fit />
			<Steps />
		</>
	);
}
