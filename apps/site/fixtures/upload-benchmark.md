---
comments:
  - id: night-before
    anchor:
      heading: Measurements
      block: "11800"
      quote: "11800"
      cell:
        version: 1
        table: upload-measurements
        column: { key: before, label: Before, index: 3 }
        row: { id: Night, index: 3 }
        context:
          - column: Original
            value: "8388608"
          - column: After
            value: "1500"
    resolved: false
    messages:
      - id: night-ask
        author: human
        body: Why is Night so much slower than Beach? It is only 1.5 MB bigger.
        createdAt: 2026-11-30T15:12:00Z
      - id: night-reply
        author: agent
        body: It is in line with the others. Before resizing, every photo uploads at about 1.5 seconds per MB, so 1.5 MB more costs about 2.4 seconds. I added that rate as a note under the table.
        createdAt: 2026-11-30T15:20:00Z
---

# Photo upload benchmark

How long a photo takes to upload on a cellular connection, before and after resizing it on the
phone.

## Measurements

Each row is the median of 20 uploads of the same photo.

<DataTable
id="upload-measurements"
rowKey="photo"
caption="Upload time by photo"
columns={[
{ key: "photo", label: "Photo", type: "text" },
{ key: "original", label: "Original", type: "bytes", unit: "B" },
{ key: "resized", label: "Resized", type: "bytes", unit: "B", bars: true },
{ key: "before", label: "Before", type: "time", unit: "ms", group: "Cellular upload", bars: true },
{ key: "after", label: "After", type: "time", unit: "ms", group: "Cellular upload", bars: true },
]}
data={[
{ photo: "Beach", original: 6815744, resized: 917504, before: 9400, after: 1300 },
{ photo: "Street", original: 4718592, resized: 786432, before: 6600, after: 1100 },
{ photo: "Portrait", original: 3145728, resized: 655360, before: 4400, after: 950 },
{ photo: "Night", original: 8388608, resized: 1048576, before: 11800, after: 1500 },
]}
/>

Before resizing, upload time follows the size of the original: about 1.5 seconds per MB for
every photo.

<Chart
id="upload-chart"
type="bar"
filename="upload-times.json"
unit="s"
caption="Median upload time on each connection, before and after resizing."
data={[
{ label: "Wi-Fi", before: 2.1, after: 0.4 },
{ label: "5G", before: 4.8, after: 0.8 },
{ label: "LTE", before: 9.2, after: 1.6 },
]}
series={["before", "after"]}
yLabel="Upload time"
/>
