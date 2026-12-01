import type { ComponentProps } from "react";
import type Chart from "@mdxserve/web/src/builtins/Chart";
import type DataTable from "@mdxserve/web/src/builtins/DataTable";

/**
 * The example plan's table, chart and flowchart, exactly as `apps/mobile/sample-server/01-example-plan.mdx`
 * writes them. The site renders them with the reader's own components, so what a visitor sorts,
 * converts and zooms is what the reader does.
 */
export const UPLOAD_TABLE: ComponentProps<typeof DataTable> = {
	id: "upload-measurements",
	rowKey: "photo",
	caption: "Upload time by photo",
	columns: [
		{ key: "photo", label: "Photo", type: "text" },
		{ key: "original", label: "Original", type: "bytes", unit: "B" },
		{ key: "resized", label: "Resized", type: "bytes", unit: "B", bars: true },
		{
			key: "before",
			label: "Before",
			type: "time",
			unit: "ms",
			group: "Cellular upload",
			bars: true,
		},
		{
			key: "after",
			label: "After",
			type: "time",
			unit: "ms",
			group: "Cellular upload",
			bars: true,
		},
	],
	data: [
		{ photo: "Beach", original: 6815744, resized: 917504, before: 9400, after: 1300 },
		{ photo: "Street", original: 4718592, resized: 786432, before: 6600, after: 1100 },
		{ photo: "Portrait", original: 3145728, resized: 655360, before: 4400, after: 950 },
		{ photo: "Night", original: 8388608, resized: 1048576, before: 11800, after: 1500 },
	],
};

/** The table as an agent writes it in Markdown, before the reader draws it. */
export const UPLOAD_TABLE_MARKDOWN = `| Photo    | Original | Resized | Before | After |
| -------- | -------- | ------- | ------ | ----- |
| Beach    | 6815744  | 917504  | 9400   | 1300  |
| Street   | 4718592  | 786432  | 6600   | 1100  |
| Portrait | 3145728  | 655360  | 4400   | 950   |
| Night    | 8388608  | 1048576 | 11800  | 1500  |`;

export const UPLOAD_CHART: ComponentProps<typeof Chart> = {
	id: "upload-chart",
	type: "bar",
	filename: "upload-times.json",
	unit: "s",
	caption: "Median upload time on each connection, before and after resizing.",
	data: [
		{ label: "Wi-Fi", before: 2.1, after: 0.4 },
		{ label: "5G", before: 4.8, after: 0.8 },
		{ label: "LTE", before: 9.2, after: 1.6 },
	],
	series: ["before", "after"],
	yLabel: "Upload time",
	// The builtin's own defaults, which the reader fills in for a prop the document leaves out.
	orientation: "vertical",
	values: [],
	height: 220,
	legend: true,
};

export const UPLOAD_FLOWCHART = `flowchart TD
  Pick[Photo picked] --> Big{Longer than 2048 px?}
  Big -->|Yes| Resize[Resize on the phone]
  Big -->|No| Upload
  Resize --> Upload[Upload the resized file]
  Upload --> Confirmed{Server confirmed?}
  Confirmed -->|Yes| Done[Delete the temporary copy]
  Confirmed -->|No| Retry[Keep the original and retry]
  Retry --> Upload`;
