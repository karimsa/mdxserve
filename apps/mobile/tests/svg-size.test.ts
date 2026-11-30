import { describe, expect, it } from "@jest/globals";
import { svgSize } from "../src/document/svg-size";

describe("the size an SVG gives itself", () => {
	it("is its root's width and height, in CSS pixels", () => {
		expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20">')).toEqual({
			width: 80,
			height: 20,
		});
		expect(svgSize("<?xml version='1.0'?><svg width='96px' height='96px'/>")).toEqual({
			width: 96,
			height: 96,
		});
	});

	it("falls back to the viewBox, scaling one missing length to it", () => {
		expect(svgSize('<svg viewBox="0 0 48 32">')).toEqual({ width: 48, height: 32 });
		expect(svgSize('<svg width="96" viewBox="0 0 48 32">')).toEqual({ width: 96, height: 64 });
		expect(svgSize('<svg width="100%" height="100%" viewBox="0,0,10,5">')).toEqual({
			width: 10,
			height: 5,
		});
	});

	it("says nothing for markup with no size or no svg", () => {
		expect(svgSize("<svg>")).toBeNull();
		expect(svgSize("<html></html>")).toBeNull();
	});
});
