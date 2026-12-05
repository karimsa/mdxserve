import type { ReactNode } from "react";
import { Container, Eyebrow, InlineCode } from "../components/parts";

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<>
			<h2 className="mt-5 text-2xl font-extrabold tracking-[-0.018em] text-text-heading">
				{title}
			</h2>
			{children}
		</>
	);
}

export function Privacy() {
	return (
		<Container
			width="max-w-[720px]"
			className="flex flex-col gap-[18px] pt-12 pb-20 text-[16.5px] leading-[1.72] sm:pt-16"
		>
			<Eyebrow>Privacy policy</Eyebrow>
			<h1 className="text-[34px] leading-[1.12] font-extrabold tracking-[-0.026em] text-text-heading sm:text-[42px]">
				We collect nothing
			</h1>
			<p className="text-[19px] text-text-muted">
				mdxserve has no accounts, no analytics, no telemetry, no ads and no tracking. That is true
				of this website, the server, the command line tool and the iPhone and Android apps.
			</p>
			<p className="text-sm text-text-muted">
				Effective November 30, 2026. Published by Karim Alibhai.
			</p>

			<Section title="Your documents">
				<p>
					Your documents stay on the computer that runs the server. Documents and comments travel
					only between that server and the devices you pair with it. We run no server that sees
					them.
				</p>
			</Section>

			<Section title="This website">
				<p>
					The website sets no cookies and loads no analytics scripts, third-party fonts or embeds.
					It stores two things in your browser, which never leave it: your choice of light or dark
					theme, and how you last arranged the example tables, such as the column you sorted by.
				</p>
				<p>
					The website is hosted by Vercel. Like any host, Vercel processes each request, including
					your IP address and browser type, to serve the page, and keeps its own logs under its own
					privacy policy.
				</p>
			</Section>

			<Section title="The server and command line tool">
				<p>
					mdxserve makes one request of its own: at most once a day, the command line tool asks the
					npm registry whether a newer version exists. Set{" "}
					<InlineCode>NO_UPDATE_NOTIFIER</InlineCode> or run{" "}
					<InlineCode>mdxserve config set updateNotifier.enabled false</InlineCode> to turn it off.
				</p>
				<p>
					Installing with npm or npx downloads the package from npm, under npm's privacy policy.
				</p>
				<p>
					The pages the server serves store two things in your browser, which never leave it: the
					reader's own settings, and a record, named{" "}
					<InlineCode>mdxserve:paired:&lt;server id&gt;</InlineCode>, of when this browser last
					paired with that server, so the page can tell a browser that was unpaired from one that is
					new. They set no cookies of their own besides the pairing credentials the server issues.
				</p>
				<p>
					The server advertises itself on your local network so the app can find it. The advert
					carries its name, port and version, never the names of your roots. Pass{" "}
					<InlineCode>--no-advertise</InlineCode> to turn it off.
				</p>
			</Section>

			<Section title="The iPhone and Android apps">
				<p>
					The app keeps your list of servers on the device and its pairing with each server in the
					iOS keychain, or on Android in storage encrypted with a key held in the Android Keystore.
					Removing a server ends that pairing.
				</p>
				<p>
					On iPhone it asks for Local Network access to find servers on your Wi-Fi. On Android it
					finds them without asking, and Android 17 and later lets you turn that off under Nearby
					devices in Settings. On both it asks for the camera when you open the scanner, to scan a
					pairing code. No image is kept or sent. On Android it also has permission to use the
					internet and to read the state of the network and Wi-Fi, to reach your servers.
				</p>
				<p>
					If you add a Tailscale API key, it is kept in the iOS keychain, or on Android in the same
					Keystore-backed storage, and sent only to api.tailscale.com.
				</p>
				<p>
					Apple and Google give app developers totals for installs and crashes from people who chose
					to share them with developers. We receive those totals and nothing that identifies you.
					The app itself contains no analytics, ads or crash reporting.
				</p>
			</Section>

			<Section title="Services you choose to use">
				<p>
					Tailscale and your coding agent are yours to choose. mdxserve sends your agent nothing.
					What you send it is between you and its vendor.
				</p>
			</Section>

			<Section title="Contact">
				<p>
					Email sent to <a href="mailto:hey@karim.build">hey@karim.build</a> is kept so it can be
					answered. Issues on GitHub are public.
				</p>
			</Section>

			<Section title="Children and changes">
				<p>
					mdxserve is not directed at children and collects nothing from anyone. When this policy
					changes, the change is recorded in the project's public history on GitHub and the date
					above moves.
				</p>
			</Section>
		</Container>
	);
}
