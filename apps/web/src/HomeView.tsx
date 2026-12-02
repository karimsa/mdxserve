import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { gitBranchLabel, shortenHome } from "@mdxserve/client/format";
import { trpc } from "./api";
import { stagger } from "./motion";
import { BranchBadge } from "@mdxserve/ui/primitives/BranchBadge";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { HomeEmptyState } from "./HomeEmptyState";
import { useListing, type Route, type ListingNode } from "./router";

function countDocs(nodes: ListingNode[] | null): number {
	if (!nodes) return 0;
	let count = 0;
	for (const node of nodes) {
		if (node.isDoc) count++;
		if (node.children) count += countDocs(node.children);
	}
	return count;
}

const rowVariants = {
	initial: { opacity: 0, y: 4 },
	enter: { opacity: 1, y: 0 },
};

/**
 * Landing page listing every mounted root; the server serves this at "/"
 * whenever the root count isn't exactly one (zero mounted roots, or more
 * than one — a single root redirects straight to its listing instead).
 */
export function HomeView({ route }: { route: Extract<Route, { kind: "home" }> }) {
	const { roots: liveRoots } = useListing();
	// Roots can be added/removed at runtime; once the listing query has loaded,
	// trust it over the route's own snapshot so the page updates without a
	// reload. Before that first load, fall back to what the server embedded
	// so the list doesn't flash empty.
	const roots = liveRoots ?? route.roots;
	const nodesByDir = new Map((liveRoots ?? []).map((root) => [root.dir, root.nodes]));
	// The branch each root is on comes from `listRoots`, asked again whenever this page mounts:
	// a checkout elsewhere sends no signal. An older server sends none.
	const { data: listed } = useQuery(trpc.listRoots.queryOptions());
	const branchByDir = new Map(
		(listed?.roots ?? []).flatMap((root) =>
			root.gitBranch ? [[root.dir, gitBranchLabel(root.gitBranch)] as const] : [],
		),
	);

	if (roots.length === 0) return <HomeEmptyState />;

	return (
		<motion.div
			variants={stagger}
			initial="initial"
			animate="enter"
			className="divide-y divide-border-subtle border-y border-border-subtle"
		>
			{roots.map((root) => {
				const docCount = countDocs(nodesByDir.get(root.dir) ?? null);
				const branch = branchByDir.get(root.dir);
				return (
					<motion.div
						key={root.dir}
						variants={rowVariants}
						className="group flex items-center rounded-md hover:bg-surface-hover"
					>
						{/* Plain <a>: the router's global click delegation (apps/web/src/router.ts)
						    intercepts this for client-side navigation. */}
						<a
							href={`${root.dir}/`}
							className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 pl-2"
						>
							<Icon name="folder" size="md" className="shrink-0 text-text-subtle" />
							<span className="flex min-w-0 flex-col">
								<span className="truncate font-sans font-medium leading-normal text-[length:var(--size-md)]">
									{root.name}
								</span>
								<span className="flex min-w-0 items-center font-mono font-normal leading-normal text-[length:var(--size-xs)] text-text-subtle">
									<span className="truncate">{shortenHome(root.dir)}</span>
									{branch ? (
										<span
											className="flex min-w-0 max-w-[60%] shrink-0 pl-1.5"
											title={branch.spoken}
											data-testid="home-root-branch"
											data-tone={branch.tone}
										>
											<span className="sr-only">{branch.spoken}</span>
											<span aria-hidden="true" className="flex min-w-0">
												<BranchBadge tone={branch.tone} icon={branch.icon} text={branch.text} />
											</span>
										</span>
									) : null}
								</span>
							</span>
							<span className="ml-auto flex shrink-0 items-center gap-4 pl-4 font-mono font-normal leading-[1.62] text-[length:var(--size-xs)] text-text-subtle tabular-nums">
								{docCount} {docCount === 1 ? "doc" : "docs"}
							</span>
						</a>
					</motion.div>
				);
			})}
		</motion.div>
	);
}
