import type { ReactNode } from "react";
import commentsShot from "../../../app-store/screenshots/comments.png";
import readerShot from "../../../app-store/screenshots/reader.png";
import { UploadChart, UploadTable } from "../components/Live";
import {
	Container,
	Eyebrow,
	GITHUB_URL,
	INSTALL_COMMAND,
	Terminal,
	type TerminalLine,
} from "../components/parts";
import { ReaderShot } from "../components/ReaderShot";

const PANE =
	"min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface-card shadow-md";
const H3 = "text-[19px] font-bold text-text-heading";
const BODY = "text-[15px] text-text-muted";

interface SetupStep {
	title: string;
	body: ReactNode;
	lines: readonly TerminalLine[];
	note?: string;
}

const SETUP_STEPS: SetupStep[] = [
	{
		title: "Install",
		body: "You need Node 22.14 or newer.",
		lines: [{ kind: "command", text: INSTALL_COMMAND }],
	},
	{
		title: "Run setup",
		body: "It installs the skills that teach your agent to write docs that render well, offers the folders it finds, and starts the server.",
		lines: [
			{ kind: "command", text: "mdxserve setup" },
			{ kind: "output", text: "==> Installing skills" },
			{ kind: "output", text: "==> Starting the server" },
			{
				kind: "answer",
				question: "No server is running. Start mdxserve under oxmgr (oxmgr start mdxserve)?",
				answer: "y",
			},
			{
				kind: "output",
				text: "mdxserve is running under oxmgr (`oxmgr logs mdxserve` shows its URL)",
			},
			{ kind: "output", text: "==> Offering folders to serve" },
			{ kind: "output", text: "Folders to serve" },
			{ kind: "output", text: " ◉ /Users/you/project/docs (docs in the current folder)" },
			{ kind: "output", text: " ◉ /Users/you/.claude/plans (Claude Code plans)" },
			{ kind: "output", text: " ◉ /Users/you/.codex/plans (Codex plans)" },
		],
		note: "Shortened: the skills installer asks which skills and agents first, and setup lists only the folders that exist on your computer. If oxmgr is not installed, it skips the server step.",
	},
	{
		title: "Pair your browser",
		body: "Every browser pairs once before it can read. This opens one that already has. A server started with --auth open pairs a browser on its own.",
		lines: [
			{ kind: "command", text: "mdxserve pair --open" },
			{
				kind: "output",
				text: "Opened the pairing page in this computer's browser (http://127.0.0.1:4040).",
			},
		],
	},
];

const MORE = [
	{ title: "Read on your phone", detail: "mdxserve pair, then scan the QR code" },
	{ title: "Reach it away from home", detail: "with Tailscale" },
	{ title: "Serve more folders", detail: "mdxserve roots add" },
];

function PartOne() {
	return (
		<Container className="flex flex-col gap-6 pt-10 pb-6">
			<h2 className="text-[28px] font-extrabold tracking-[-0.02em] text-text-heading">
				Part one: set up
			</h2>
			{SETUP_STEPS.map((step, index) => (
				<div key={step.title} className="flex flex-wrap items-start gap-6">
					<div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1.5">
						<div className="font-mono text-xs text-text-accent">
							{String(index + 1).padStart(2, "0")}
						</div>
						<h3 className={H3}>{step.title}</h3>
						<p className={BODY}>{step.body}</p>
					</div>
					<div className="flex min-w-0 flex-[2_1_480px] flex-col gap-2">
						<Terminal lines={step.lines} />
						{step.note ? <p className="text-[13px] text-text-muted">{step.note}</p> : null}
					</div>
				</div>
			))}
			<ul className="m-0 flex list-none flex-col overflow-hidden rounded-[10px] border border-border-default bg-surface-card p-0">
				{MORE.map((item) => (
					<li
						key={item.title}
						className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle px-[18px] py-3.5 last:border-b-0"
					>
						<span aria-hidden="true" className="text-text-subtle">
							+
						</span>
						<span className="flex-1 text-[15px] font-bold text-text-heading">{item.title}</span>
						<span className="text-[13.5px] text-text-muted">{item.detail}</span>
					</li>
				))}
			</ul>
		</Container>
	);
}

function UserBubble({ children }: { children: ReactNode }) {
	return (
		<div className="max-w-[88%] self-end rounded-[14px_14px_4px_14px] bg-surface-accent px-4 py-3 text-[14.5px] leading-[1.55] text-white">
			{children}
		</div>
	);
}

/** The agent's reply: what it ran (mono), then what it said. */
function AgentBubble({ ran, children }: { ran: readonly string[]; children: ReactNode }) {
	return (
		<div className="flex max-w-[92%] flex-col gap-2 self-start rounded-[14px_14px_14px_4px] border border-border-default bg-surface-card px-4 py-3 text-[14.5px] leading-[1.55]">
			<div className="font-mono text-xs text-text-muted">
				{ran.map((line) => (
					<div key={line}>{line}</div>
				))}
			</div>
			<div>{children}</div>
		</div>
	);
}

/** One beat: what was said on the left, what mdxserve showed on the right. */
function Beat({ title, said, children }: { title: string; said?: ReactNode; children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-stretch gap-6">
			<div className="flex min-w-0 flex-[1_1_380px] flex-col gap-3">
				<div className="text-[13px] font-bold text-text-muted">{title}</div>
				{said}
			</div>
			<div className="min-w-0 flex-[1.25_1_460px]">{children}</div>
		</div>
	);
}

function PartTwo() {
	return (
		<Container className="flex flex-col gap-8 pt-14 pb-[72px]">
			<div className="flex max-w-[700px] flex-col gap-2">
				<h2 className="text-[28px] font-extrabold tracking-[-0.02em] text-text-heading">
					Part two: a session with your agent
				</h2>
				<p className="text-[16.5px] text-text-muted">
					On the left, what was said. On the right, what mdxserve showed.
				</p>
			</div>

			<Beat
				title="1. Ask for the measurements"
				said={
					<>
						<UserBubble>
							Measure how long photo uploads take on Wi-Fi, 5G and LTE, before and after resizing on
							the phone. Write it up in docs.
						</UserBubble>
						<AgentBubble
							ran={[
								"Ran the benchmark, 20 uploads per photo",
								"Wrote docs/upload-benchmark.md",
								"mdxserve validate: OK",
							]}
						>
							The report is in docs/upload-benchmark.md. Each row is the median of 20 uploads of the
							same photo.
						</AgentBubble>
					</>
				}
			>
				<div className={PANE}>
					<div className="border-b border-border-subtle bg-surface-sunken px-3.5 py-2 font-mono text-xs text-text-muted">
						docs / upload-benchmark.md
					</div>
					<div className="flex flex-col gap-4 p-4 sm:p-6">
						<div className="text-[21px] font-extrabold tracking-[-0.018em] text-text-heading">
							Photo upload benchmark
						</div>
						<UploadTable id="benchmark-measurements" />
						<UploadChart />
					</div>
				</div>
			</Beat>

			<Beat
				title="2. Explore it yourself"
				said={
					<div className="flex flex-col gap-2 rounded-xl border border-dashed border-border-strong px-[18px] py-4 text-[15px] text-text-muted">
						<div>No prompt needed. In the reader you:</div>
						<div>Sort by the slowest upload.</div>
						<div>Switch the sizes from bytes to megabytes.</div>
						<div>Filter to photos over 4 MB.</div>
						<div className="text-[13.5px]">Your view changes. The file does not.</div>
					</div>
				}
			>
				<div className={PANE}>
					<div className="border-b border-border-subtle bg-surface-sunken px-4 py-2.5 text-[13px] text-text-muted">
						Try it: click a header to sort. Open a column's menu to change its unit or filter it.
					</div>
					<UploadTable id="explore-measurements" />
				</div>
			</Beat>

			<Beat
				title="3. Question a number"
				said={
					<>
						<UserBubble>Look at my comments on the benchmark.</UserBubble>
						<AgentBubble
							ran={[
								"Read 1 open thread",
								"Reran Night, 20 uploads",
								"Edited docs/upload-benchmark.md",
							]}
						>
							Night is in line with the others: before resizing, every photo uploads at about 1.5
							seconds per MB. I replied in the thread and added the rate under the table.
						</AgentBubble>
					</>
				}
			>
				<div className={`${PANE} self-start`}>
					<ReaderShot
						shot="guide-thread"
						alt="The benchmark table in mdxserve with a comment thread open on the 11.8 second cell, showing the question and the agent's reply"
					/>
				</div>
			</Beat>

			<Beat
				title="4. Ask for the plan, read it anywhere"
				said={
					<>
						<UserBubble>Resizing is worth it. Write the plan.</UserBubble>
						<AgentBubble ran={["Wrote plans/resize-photos.md", "mdxserve validate: OK"]}>
							The plan is ready for review. I will wait for your comments before I start.
						</AgentBubble>
						<p className="text-sm text-text-muted">
							You read it on your phone and leave one comment. The agent has it when you are back at
							your desk.
						</p>
					</>
				}
			>
				<div className="flex max-h-[420px] justify-center gap-5 overflow-hidden rounded-xl bg-[#030712] px-6 pt-6">
					<img
						src={readerShot}
						alt="The plan in the iPhone app"
						width={1206}
						height={2622}
						className="block h-auto w-[46%] self-start"
					/>
					<img
						src={commentsShot}
						alt="A comment thread on the plan in the iPhone app"
						width={1206}
						height={2622}
						className="block h-auto w-[46%] self-start"
					/>
				</div>
			</Beat>
		</Container>
	);
}

const NEXT = [
	{
		title: "Pairing and networks",
		body: "Phones, Tailscale and auth modes",
		path: "docs/remote-access.md",
	},
	{
		title: "What a document can use",
		body: "Components, charts and diagrams",
		path: "example/README.md",
	},
	{
		title: "The HTTP API",
		body: "Every typed procedure the server offers",
		path: "docs/http-api.md",
	},
];

function Next() {
	return (
		<div className="border-t border-border-default bg-surface-sunken">
			<Container className="flex flex-col gap-4 pt-12 pb-14">
				<h2 className="text-2xl font-extrabold tracking-[-0.02em] text-text-heading">Next</h2>
				<div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">
					{NEXT.map((item) => (
						<a
							key={item.path}
							href={`${GITHUB_URL}/blob/main/${item.path}`}
							className="flex flex-col gap-1 rounded-[10px] border border-border-default bg-surface-card px-[18px] py-4 no-underline"
						>
							<span className="font-bold text-text-heading">{item.title}</span>
							<span className="text-sm text-text-muted">{item.body}</span>
							<span className="mt-1 font-mono text-xs text-text-accent">
								{item.path} on GitHub ↗
							</span>
						</a>
					))}
				</div>
			</Container>
		</div>
	);
}

export function GetStarted() {
	return (
		<>
			<Container className="flex flex-col gap-3.5 pt-12 pb-6 sm:pt-16">
				<Eyebrow>Get started</Eyebrow>
				<h1 className="max-w-[760px] text-[34px] leading-[1.1] font-extrabold tracking-[-0.026em] text-text-heading sm:text-[46px]">
					Set up mdxserve and review your first doc
				</h1>
				<p className="max-w-[680px] text-lg text-text-muted">
					Part one installs mdxserve and opens it in your browser. Part two follows a session where
					an agent writes a benchmark report and you review it.
				</p>
			</Container>
			<PartOne />
			<PartTwo />
			<Next />
		</>
	);
}
