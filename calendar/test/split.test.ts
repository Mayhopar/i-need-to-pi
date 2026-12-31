import assert from "node:assert/strict";
import { it } from "node:test";
import { draggedTo, SPLIT, shareOf, sideOf, stepped } from "../split.ts";

it("has the list beside the calendar from 720 px on, and below it under that", () => {
	assert.equal(sideOf(719), "below");
	assert.equal(sideOf(720), "beside");
});

it("follows the divider, and leaves both sides room", () => {
	assert.equal(draggedTo(SPLIT, "beside", 340, 1200).width, 340);
	assert.equal(draggedTo(SPLIT, "beside", 120, 1200).width, 180);
	assert.equal(draggedTo(SPLIT, "beside", 1100, 1200).width, 880);
	assert.equal(draggedTo(SPLIT, "below", 400, 800).share, 0.5);
	assert.equal(draggedTo(SPLIT, "below", 60, 800).share, 96 / 800);
	assert.equal(draggedTo(SPLIT, "below", 790, 800).share, 0.75);
	// Each side keeps its own: a phone's height says nothing of a desktop's width.
	assert.equal(draggedTo(SPLIT, "below", 400, 800).width, SPLIT.width);
	assert.equal(draggedTo(SPLIT, "beside", 340, 1200).share, SPLIT.share);
});

it("folds at the edge, keeps the size it had, and opens again when dragged back", () => {
	const wide = draggedTo(SPLIT, "beside", 340, 1200);
	const folded = draggedTo(wide, "beside", 60, 1200);
	assert.deepEqual(folded, { ...wide, folded: true });
	assert.equal(draggedTo(folded, "beside", 89, 1200).folded, true);
	assert.deepEqual(draggedTo(folded, "beside", 90, 1200), { ...wide, width: 180, folded: false });
	assert.equal(draggedTo(SPLIT, "below", 40, 800).folded, true);
	assert.equal(draggedTo({ ...SPLIT, folded: true }, "below", 300, 800).folded, false);
});

it("gives the list its least where there is no room for both", () => {
	assert.equal(draggedTo(SPLIT, "below", 200, 240).share, 96 / 240);
});

it("goes by steps for the keyboard, from what is there", () => {
	assert.equal(stepped(SPLIT, "beside", 1, 1200).width, SPLIT.width + 16);
	assert.equal(stepped(SPLIT, "beside", -1, 1200).width, SPLIT.width - 16);
	assert.equal(stepped({ ...SPLIT, width: 180 }, "beside", -1, 1200).width, 180);
	assert.equal(stepped(SPLIT, "below", 1, 800).share?.toFixed(3), "0.420");
	// Folded, a step opens it as it was.
	assert.deepEqual(stepped({ ...SPLIT, folded: true }, "beside", 1, 1200), SPLIT);
});

it("says how much of the pane the list has, in percent", () => {
	assert.equal(shareOf(SPLIT, "beside", 1300), 20);
	assert.equal(shareOf(SPLIT, "below", 390), 40);
	assert.equal(shareOf({ ...SPLIT, folded: true }, "below", 390), 0);
});
