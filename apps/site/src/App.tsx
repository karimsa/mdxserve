import { useEffect, type ComponentType } from "react";
import { Layout } from "./components/Layout";
import { GetStarted } from "./pages/GetStarted";
import { Home } from "./pages/Home";
import { NotFound } from "./pages/NotFound";
import { Privacy } from "./pages/Privacy";
import { Support } from "./pages/Support";
import { usePath } from "./router";

interface Route {
	title: string;
	description: string;
	Page: ComponentType;
}

const routes: Record<string, Route> = {
	"/": {
		title: "mdxserve: review your agent's docs like a PR",
		description: "Review your agent's docs in style",
		Page: Home,
	},
	"/get-started": {
		title: "Get started with mdxserve",
		description:
			"Install mdxserve, pair your browser and follow a session where an agent writes a report and you review it.",
		Page: GetStarted,
	},
	"/privacy": {
		title: "Privacy policy · mdxserve",
		description:
			"mdxserve collects nothing: no accounts, no analytics, no telemetry, no ads. This is how the website, the server and the iPhone app treat your data.",
		Page: Privacy,
	},
	"/support": {
		title: "Support · mdxserve",
		description: "Report a bug, ask a question or fix a common problem with mdxserve.",
		Page: Support,
	},
};

const notFound: Route = {
	title: "Page not found · mdxserve",
	description: "This page does not exist.",
	Page: NotFound,
};

export function App() {
	const path = usePath();
	const route = routes[path] ?? notFound;

	useEffect(() => {
		document.title = route.title;
		document.querySelector('meta[name="description"]')?.setAttribute("content", route.description);
	}, [route]);

	return (
		<Layout>
			<route.Page />
		</Layout>
	);
}
