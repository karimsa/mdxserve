import Chart from "@mdxserve/web/src/builtins/Chart";
import DataTable from "@mdxserve/web/src/builtins/DataTable";
import { CodeBlock } from "@mdxserve/web/src/CodeBlock";
import { UPLOAD_CHART, UPLOAD_FLOWCHART, UPLOAD_TABLE } from "../sample";

/*
 * The reader's own table, chart and diagram viewer, fed the example plan's data
 * (apps/mobile/sample-server/01-example-plan.mdx). A visitor sorts, converts and zooms them
 * exactly as the reader does.
 */

/**
 * `id` names the table's saved view (how the reader last sorted it), so two tables on one page
 * need two ids.
 */
export function UploadTable({ id = UPLOAD_TABLE.id }: { id?: string }) {
	return <DataTable {...UPLOAD_TABLE} id={id} />;
}

export function UploadChart() {
	return <Chart {...UPLOAD_CHART} />;
}

export function UploadDiagram() {
	return (
		<CodeBlock
			lang="mermaid"
			title={null}
			showLineNumbers={false}
			highlightLines={[]}
			value={UPLOAD_FLOWCHART}
		/>
	);
}
