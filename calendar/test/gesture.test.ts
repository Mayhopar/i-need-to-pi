import assert from "node:assert/strict";
import { it } from "node:test";
import { activationVerdict, hasTravelled, holdToArmMs, resizeVerdict } from "../gesture.ts";

it("makes a drag of a press that both travelled 5 px and lasted 150 ms", () => {
	for (const pointer of ["mouse", "pen"]) {
		assert.equal(activationVerdict(pointer, 4, 0, 200), "wait");
		assert.equal(activationVerdict(pointer, 5, 0, 149), "wait");
		assert.equal(activationVerdict(pointer, 5, 0, 150), "arm");
		assert.equal(activationVerdict(pointer, -3, -4, 150), "arm");
		assert.equal(activationVerdict(pointer, 0, 0, 5000), "wait");
	}
});

it("holds a touch for 450 ms, and takes 10 px of movement as a scroll", () => {
	assert.equal(holdToArmMs("touch"), 450);
	assert.deepEqual(["mouse", "pen"].map(holdToArmMs), [null, null]);
	assert.equal(activationVerdict("touch", 0, 9, 200), "wait");
	assert.equal(activationVerdict("touch", 0, 10, 200), "abort");
	assert.equal(activationVerdict("touch", -6, 8, 200), "abort");
	// The hold alone arms a touch, never its travel.
	assert.equal(activationVerdict("touch", 5, 0, 200), "wait");
});

it("drags what a finger holds once it moved 5 px, any way", () => {
	assert.equal(hasTravelled(0, 0), false);
	assert.equal(hasTravelled(3, -3), false);
	assert.equal(hasTravelled(0, 5), true);
	assert.equal(hasTravelled(-3, -4), true);
});

it("resizes once an edge is dragged 4 px up or down, at once and never sideways", () => {
	assert.equal(resizeVerdict("mouse", 30, 3), "wait");
	assert.equal(resizeVerdict("mouse", 0, 4), "arm");
	assert.equal(resizeVerdict("pen", 0, -4), "arm");
});
