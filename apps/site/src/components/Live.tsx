import Chart from "@mdxserve/web/src/builtins/Chart";
import DataTable from "@mdxserve/web/src/builtins/DataTable";
import { CodeBlock } from "@mdxserve/web/src/CodeBlock";
import type { ReactNode } from "react";
import { UPLOAD_CHART, UPLOAD_FLOWCHART, UPLOAD_TABLE } from "../sample";

/*
 * The reader's own table, chart and diagram viewer, fed the example plan's data
 * (apps/mobile/sample-server/01-example-plan.mdx). A visitor sorts, converts and zooms them
 * exactly as the reader does.
 */

/**
 * In a document the reader's blocks carry prose margins. On the site each sits in a layout of
 * its own, so `site-live` (site.css) removes them. `not-prose` is the reader's marker for a
 * block that keeps its own typography: its code block pads its lines only under that class or
 * inside a document.
 */
function Live({ children }: { children: ReactNode }) {
	return <div className="site-live not-prose min-w-0">{children}</div>;
}

/**
 * `id` names the table's saved view (how the reader last sorted it), so two tables on one page
 * need two ids.
 */
export function UploadTable({ id = UPLOAD_TABLE.id }: { id?: string }) {
	return (
		<Live>
			<DataTable {...UPLOAD_TABLE} id={id} />
		</Live>
	);
}

export function UploadChart() {
	return (
		<Live>
			<Chart {...UPLOAD_CHART} />
		</Live>
	);
}

export function UploadDiagram() {
	return (
		<Live>
			<CodeBlock
				lang="mermaid"
				title={null}
				showLineNumbers={false}
				highlightLines={[]}
				value={UPLOAD_FLOWCHART}
			/>
		</Live>
	);
}
