import assert from "node:assert/strict";
import { it } from "node:test";
import { placeOf } from "../place.ts";

/** A chat pane from `left` to `right` holding a centred column 832 px wide, with a view right of it or not. */
const pane = (left: number, right: number, beside = false) => ({
	paneLeft: left,
	paneRight: right,
	columnRight: left + (right - left + 832) / 2,
	beside,
});

it("stands right of the column and stops before the pane's edge, at most 260 wide", () => {
	// A 1612 px pane: 390 px of margin at each side.
	assert.deepEqual(placeOf(pane(300, 1912)), { left: 1230, width: 260, tight: false });
});

it("takes what a narrower margin leaves, and is tight under 200", () => {
	// A 1204 px pane (a 14-inch screen, the sidebar open): 186 px of margin, 162 for the panel.
	assert.deepEqual(placeOf(pane(300, 1504)), { left: 1026, width: 162, tight: true });
});

it("is gone where the margin leaves it under 150", () => {
	// A 972 px pane: 70 px of margin.
	assert.equal(placeOf(pane(300, 1272)), null);
	assert.equal(placeOf(pane(0, 1179)), null);
	assert.notEqual(placeOf(pane(0, 1180)), null);
});

it("is gone while anything shows right of the chat, however wide the pane", () => {
	assert.equal(placeOf(pane(300, 1912, true)), null);
});

it("never changes with a pane that starts elsewhere", () => {
	assert.deepEqual(placeOf(pane(0, 1612)), { left: 1230, width: 260, tight: false });
});
