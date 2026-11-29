// Turns a line of text set in a TrueType font into SVG path data, so the opening screen's
// wordmark is drawn as shapes and never depends on a font being installed where it renders.
// Reads only what that needs: the character map, advance widths, glyph outlines and the pair
// kerning in GPOS (TrueType fonts from Google Fonts carry no legacy `kern` table).
import { readFileSync } from "node:fs";

/** A font file's tables, by tag. */
function tables(font) {
	const count = font.readUInt16BE(4);
	const byTag = {};
	for (let index = 0; index < count; index++) {
		const record = 12 + 16 * index;
		byTag[font.toString("latin1", record, record + 4)] = font.readUInt32BE(record + 8);
	}
	return byTag;
}

/** The glyph id of a character, from a format 4 subtable of `cmap`. */
function glyphLookup(font, cmap) {
	const subtables = font.readUInt16BE(cmap + 2);
	for (let index = 0; index < subtables; index++) {
		const offset = cmap + font.readUInt32BE(cmap + 4 + 8 * index + 4);
		if (font.readUInt16BE(offset) !== 4) continue;
		const segments = font.readUInt16BE(offset + 6) / 2;
		const ends = offset + 14;
		const starts = ends + 2 * segments + 2;
		const deltas = starts + 2 * segments;
		const rangeOffsets = deltas + 2 * segments;
		return (char) => {
			const code = char.codePointAt(0);
			for (let segment = 0; segment < segments; segment++) {
				if (code > font.readUInt16BE(ends + 2 * segment)) continue;
				const start = font.readUInt16BE(starts + 2 * segment);
				if (code < start) break;
				const delta = font.readInt16BE(deltas + 2 * segment);
				const rangeOffset = font.readUInt16BE(rangeOffsets + 2 * segment);
				if (rangeOffset === 0) return (code + delta) & 0xffff;
				const at = rangeOffsets + 2 * segment + rangeOffset + 2 * (code - start);
				const glyph = font.readUInt16BE(at);
				return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
			}
			throw new Error(`No glyph for ${JSON.stringify(char)}`);
		};
	}
	throw new Error("The font has no format 4 cmap");
}

/** A simple glyph's contours as lists of `{ x, y, onCurve }`, in font units (y up). */
function contours(font, glyf, loca, longOffsets, glyph) {
	const start = longOffsets
		? font.readUInt32BE(loca + 4 * glyph)
		: font.readUInt16BE(loca + 2 * glyph) * 2;
	const end = longOffsets
		? font.readUInt32BE(loca + 4 * glyph + 4)
		: font.readUInt16BE(loca + 2 * glyph + 2) * 2;
	if (start === end) return [];
	const offset = glyf + start;
	const contourCount = font.readInt16BE(offset);
	if (contourCount < 0) throw new Error(`Glyph ${glyph} is composite, which is not supported`);
	const endPoints = [];
	for (let index = 0; index < contourCount; index++) {
		endPoints.push(font.readUInt16BE(offset + 10 + 2 * index));
	}
	const pointCount = endPoints[contourCount - 1] + 1;
	let cursor = offset + 10 + 2 * contourCount;
	cursor += 2 + font.readUInt16BE(cursor);
	const flags = [];
	while (flags.length < pointCount) {
		const flag = font.readUInt8(cursor++);
		flags.push(flag);
		if (flag & 8) {
			const repeat = font.readUInt8(cursor++);
			for (let index = 0; index < repeat; index++) flags.push(flag);
		}
	}
	const readCoordinates = (shortBit, sameBit) => {
		const values = [];
		let value = 0;
		for (const flag of flags) {
			if (flag & shortBit) {
				const step = font.readUInt8(cursor++);
				value += flag & sameBit ? step : -step;
			} else if (!(flag & sameBit)) {
				value += font.readInt16BE(cursor);
				cursor += 2;
			}
			values.push(value);
		}
		return values;
	};
	const xs = readCoordinates(2, 16);
	const ys = readCoordinates(4, 32);
	const result = [];
	let first = 0;
	for (const last of endPoints) {
		const points = [];
		for (let index = first; index <= last; index++) {
			points.push({ x: xs[index], y: ys[index], onCurve: (flags[index] & 1) === 1 });
		}
		result.push(points);
		first = last + 1;
	}
	return result;
}

/** A coverage table: glyph id to coverage index. */
function coverage(font, offset) {
	const format = font.readUInt16BE(offset);
	const count = font.readUInt16BE(offset + 2);
	const map = new Map();
	for (let index = 0; index < count; index++) {
		if (format === 1) {
			map.set(font.readUInt16BE(offset + 4 + 2 * index), index);
		} else {
			const range = offset + 4 + 6 * index;
			const start = font.readUInt16BE(range);
			const end = font.readUInt16BE(range + 2);
			const startIndex = font.readUInt16BE(range + 4);
			for (let glyph = start; glyph <= end; glyph++) map.set(glyph, startIndex + glyph - start);
		}
	}
	return map;
}

/** A class definition table: glyph id to class (0 when absent). */
function classes(font, offset) {
	const format = font.readUInt16BE(offset);
	const map = new Map();
	if (format === 1) {
		const start = font.readUInt16BE(offset + 2);
		const count = font.readUInt16BE(offset + 4);
		for (let index = 0; index < count; index++) {
			map.set(start + index, font.readUInt16BE(offset + 6 + 2 * index));
		}
	} else {
		const count = font.readUInt16BE(offset + 2);
		for (let index = 0; index < count; index++) {
			const range = offset + 4 + 6 * index;
			const end = font.readUInt16BE(range + 2);
			for (let glyph = font.readUInt16BE(range); glyph <= end; glyph++) {
				map.set(glyph, font.readUInt16BE(range + 4));
			}
		}
	}
	return (glyph) => map.get(glyph) ?? 0;
}

/** Size in bytes of a ValueRecord with these format bits. */
function valueSize(format) {
	let bits = 0;
	for (let bit = format; bit; bit >>= 1) bits += bit & 1;
	return 2 * bits;
}

/** The x advance adjustment of a ValueRecord (0 unless it has XAdvance). */
function xAdvance(font, offset, format) {
	if (!(format & 4)) return 0;
	let skip = 0;
	if (format & 1) skip += 2;
	if (format & 2) skip += 2;
	return font.readInt16BE(offset + skip);
}

/** The pair kerning of the `kern` feature, as (left, right) => font units, from GPOS. */
function pairKerning(font, gpos) {
	if (gpos === undefined) return () => 0;
	const featureList = gpos + font.readUInt16BE(gpos + 6);
	const lookupList = gpos + font.readUInt16BE(gpos + 8);
	const lookupIndexes = new Set();
	const featureCount = font.readUInt16BE(featureList);
	for (let index = 0; index < featureCount; index++) {
		const record = featureList + 2 + 6 * index;
		if (font.toString("latin1", record, record + 4) !== "kern") continue;
		const feature = featureList + font.readUInt16BE(record + 4);
		const count = font.readUInt16BE(feature + 2);
		for (let lookup = 0; lookup < count; lookup++) {
			lookupIndexes.add(font.readUInt16BE(feature + 4 + 2 * lookup));
		}
	}
	const subtables = [];
	for (const lookupIndex of [...lookupIndexes].sort((left, right) => left - right)) {
		const lookup = lookupList + font.readUInt16BE(lookupList + 2 + 2 * lookupIndex);
		const type = font.readUInt16BE(lookup);
		const count = font.readUInt16BE(lookup + 4);
		for (let index = 0; index < count; index++) {
			let subtable = lookup + font.readUInt16BE(lookup + 6 + 2 * index);
			let subtableType = type;
			if (type === 9) {
				subtableType = font.readUInt16BE(subtable + 2);
				subtable += font.readUInt32BE(subtable + 4);
			}
			if (subtableType === 2) subtables.push(subtable);
		}
	}
	return (left, right) => {
		for (const subtable of subtables) {
			const format = font.readUInt16BE(subtable);
			const covered = coverage(font, subtable + font.readUInt16BE(subtable + 2)).get(left);
			if (covered === undefined) continue;
			const format1 = font.readUInt16BE(subtable + 4);
			const format2 = font.readUInt16BE(subtable + 6);
			const recordSize = valueSize(format1) + valueSize(format2);
			if (format === 1) {
				const set = subtable + font.readUInt16BE(subtable + 10 + 2 * covered);
				const pairs = font.readUInt16BE(set);
				for (let index = 0; index < pairs; index++) {
					const record = set + 2 + index * (2 + recordSize);
					if (font.readUInt16BE(record) === right) return xAdvance(font, record + 2, format1);
				}
			} else {
				const classOf1 = classes(font, subtable + font.readUInt16BE(subtable + 8));
				const classOf2 = classes(font, subtable + font.readUInt16BE(subtable + 10));
				const class2Count = font.readUInt16BE(subtable + 14);
				const record =
					subtable + 16 + (classOf1(left) * class2Count + classOf2(right)) * recordSize;
				return xAdvance(font, record, format1);
			}
		}
		return 0;
	};
}

/** The SVG path of one contour, mapped through `point(x, y)` to output coordinates. */
function contourPath(points, point) {
	const midpoint = (left, right) => ({
		x: (left.x + right.x) / 2,
		y: (left.y + right.y) / 2,
		onCurve: true,
	});
	// Start on a point on the curve; a contour of only control points starts between two.
	let startIndex = points.findIndex((candidate) => candidate.onCurve);
	const start =
		startIndex === -1 ? midpoint(points[0], points[points.length - 1]) : points[startIndex];
	if (startIndex === -1) startIndex = 0;
	const ordered = [...points.slice(startIndex), ...points.slice(0, startIndex)];
	if (points[startIndex] === start) ordered.shift();
	ordered.push(start);
	let path = `M${point(start.x, start.y)}`;
	let control;
	for (const current of ordered) {
		if (current.onCurve) {
			path += control
				? `Q${point(control.x, control.y)} ${point(current.x, current.y)}`
				: `L${point(current.x, current.y)}`;
			control = undefined;
		} else if (control) {
			const between = midpoint(control, current);
			path += `Q${point(control.x, control.y)} ${point(between.x, between.y)}`;
			control = current;
		} else {
			control = current;
		}
	}
	return `${path}Z`;
}

/** Rounds to 1/1000 of a point, so the output is short and the same on every machine. */
function round(value) {
	return Math.round(value * 1000) / 1000;
}

/** A font's metrics and a function that sets `text` as a path starting at `x` on `baseline`. */
export function loadFont(file) {
	const font = readFileSync(file);
	const table = tables(font);
	const unitsPerEm = font.readUInt16BE(table.head + 18);
	const longOffsets = font.readInt16BE(table.head + 50) === 1;
	const ascender = font.readInt16BE(table.hhea + 4);
	const descender = font.readInt16BE(table.hhea + 6);
	const lineGap = font.readInt16BE(table.hhea + 8);
	const metrics = font.readUInt16BE(table.hhea + 34);
	const glyphOf = glyphLookup(font, table.cmap);
	const kerning = pairKerning(font, table.GPOS);
	const advanceOf = (glyph) => font.readUInt16BE(table.hmtx + 4 * Math.min(glyph, metrics - 1));
	return {
		unitsPerEm,
		ascender,
		descender,
		lineGap,
		/**
		 * `text` at `size`, with `letterSpacing` after every character as CSS adds it. Returns
		 * the path and the advance, the x where the next run starts.
		 */
		set(text, { x, baseline, size, letterSpacing }) {
			const scale = size / unitsPerEm;
			const glyphs = [...text].map(glyphOf);
			let pen = x;
			let path = "";
			glyphs.forEach((glyph, index) => {
				const origin = pen;
				const point = (fontX, fontY) =>
					`${round(origin + fontX * scale)} ${round(baseline - fontY * scale)}`;
				for (const contour of contours(font, table.glyf, table.loca, longOffsets, glyph)) {
					path += contourPath(contour, point);
				}
				const next = glyphs[index + 1];
				const kern = next === undefined ? 0 : kerning(glyph, next);
				pen += (advanceOf(glyph) + kern) * scale + letterSpacing;
			});
			return { path, advance: pen - x };
		},
	};
}
