import type { ReactNode } from "react";
import { Container, Eyebrow, GITHUB_URL, InlineCode } from "../components/parts";
import { Link } from "../router";

const CHANNEL =
	"flex flex-col gap-1.5 rounded-xl border border-border-default bg-surface-card p-[22px] no-underline";

const PROBLEMS: { question: string; answer: ReactNode }[] = [
	{
		question: "The app cannot find my server",
		answer: (
			<>
				Check that the phone is on the same Wi-Fi and that the app has Local Network access in iOS
				Settings. On Android, tap Allow Nearby devices on the Add a server screen, or turn on Nearby
				devices for mdxserve in Settings; Android versions before 17 need nothing allowed. Or run{" "}
				<InlineCode>mdxserve pair</InlineCode> on your computer and scan the QR code.
			</>
		),
	},
	{
		question: "My browser asks me to pair",
		answer: (
			<>
				Every browser pairs once. Run <InlineCode>mdxserve pair --open</InlineCode> to open one that
				already has. To let any browser or phone that reaches the server pair itself, with no code,
				start it with <InlineCode>mdxserve serve --auth open</InlineCode>.
			</>
		),
	},
	{
		question: "I want to read away from home",
		answer: (
			<>
				The server listens only on your computer by default. The recommended way to reach it from
				elsewhere is Tailscale.{" "}
				<a href={`${GITHUB_URL}/blob/main/docs/remote-access.md`}>Read how to set it up</a>.
			</>
		),
	},
];

export function Support() {
	return (
		<Container width="max-w-[1000px]" className="flex flex-col gap-8 pt-12 pb-[72px] sm:pt-16">
			<div className="flex max-w-[680px] flex-col gap-3">
				<Eyebrow>Support</Eyebrow>
				<h1 className="text-[34px] leading-[1.12] font-extrabold tracking-[-0.026em] text-text-heading sm:text-[42px]">
					Get help with mdxserve
				</h1>
				<p className="text-lg text-text-muted">
					mdxserve is made by one person. Both routes below reach him.
				</p>
			</div>

			<div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-5">
				<a href={`${GITHUB_URL}/issues`} className={CHANNEL}>
					<span className="font-mono text-xs tracking-[0.09em] text-text-accent uppercase">
						Bugs and ideas
					</span>
					<span className="text-[19px] font-bold text-text-heading">Open an issue on GitHub</span>
					<span className="text-[15px] text-text-muted">
						Something is broken, or you want mdxserve to do something new. Search first: someone may
						have asked already.
					</span>
				</a>
				<a href="mailto:hey@karim.build" className={CHANNEL}>
					<span className="font-mono text-xs tracking-[0.09em] text-text-accent uppercase">
						Questions
					</span>
					<span className="text-[19px] font-bold text-text-heading">Email hey@karim.build</span>
					<span className="text-[15px] text-text-muted">
						You are stuck setting up, or you want to ask about the app. You get a reply from the
						person who wrote it.
					</span>
				</a>
			</div>

			<div className="flex flex-col gap-3.5">
				<h2 className="text-2xl font-extrabold tracking-[-0.018em] text-text-heading">
					Common problems
				</h2>
				<div className="overflow-hidden rounded-xl border border-border-default bg-surface-card">
					{PROBLEMS.map((problem) => (
						<div
							key={problem.question}
							className="flex flex-col gap-1 border-b border-border-subtle px-[22px] py-[18px] last:border-b-0"
						>
							<h3 className="text-[16.5px] font-bold text-text-heading">{problem.question}</h3>
							<p className="text-[15px] text-text-muted">{problem.answer}</p>
						</div>
					))}
				</div>
			</div>

			<p className="text-sm text-text-muted">
				See also the <Link to="/get-started">get started guide</Link> and the{" "}
				<Link to="/privacy">privacy policy</Link>.
			</p>
		</Container>
	);
}
