/** A tree node, as the resolver reads it. */
export type AnchorNode = { type: string; [key: string]: unknown };

/** A Markdown table node as the document tree has it, every cell plain text. */
export function markdownTable(id: string, head: string[], rows: string[][]): AnchorNode {
	const cell = (value: string) => (value === "" ? [] : [{ type: "text", value }]);
	return {
		type: "table",
		id,
		persist: true,
		align: head.map(() => null),
		head: head.map(cell),
		rows: rows.map((row) => row.map(cell)),
	};
}

/** A `DataTable` component node as the document tree has it. */
export function dataTable(
	id: string,
	columns: { key: string; label: string }[],
	data: Record<string, string | number | null>[],
	rowKey?: string,
): AnchorNode {
	return {
		type: "component",
		id,
		name: "DataTable",
		props: {
			columns: columns.map((column) => ({ ...column, type: "text" })),
			data,
			...(rowKey === undefined ? {} : { rowKey }),
		},
		children: [],
	};
}
