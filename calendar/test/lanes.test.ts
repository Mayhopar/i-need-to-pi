import assert from "node:assert/strict";
import { it } from "node:test";
import { laneStyle, lanesOf } from "../lanes.ts";

/** Blocks named a, b, c in the given order, and what they got as "lane/lanes". */
function lanes(...blocks: readonly (readonly [from: number, to: number])[]): Record<string, string> {
	const got = lanesOf(blocks.map(([from, to], index) => ({ key: "abcdef".charAt(index), from, to })));
	return Object.fromEntries([...got].sort().map(([key, { lane, lanes }]) => [key, `${lane}/${lanes}`]));
}

it("gives a block alone the whole width", () => {
	assert.deepEqual(lanes(), {});
	assert.deepEqual(lanes([0, 60]), { a: "0/1" });
	assert.deepEqual(lanes([0, 60], [90, 120]), { a: "0/1", b: "0/1" });
});

it("puts three overlapping blocks in three lanes, whatever their order", () => {
	assert.deepEqual(lanes([0, 90], [30, 120], [60, 150]), { a: "0/3", b: "1/3", c: "2/3" });
	assert.deepEqual(lanes([60, 150], [30, 120], [0, 90]), { a: "2/3", b: "1/3", c: "0/3" });
	assert.deepEqual(lanes([0, 60], [0, 60], [0, 60]), { a: "0/3", b: "1/3", c: "2/3" });
});

it("leaves touching blocks one lane", () => {
	assert.deepEqual(lanes([0, 60], [60, 120], [120, 180]), { a: "0/1", b: "0/1", c: "0/1" });
});

it("gives a block that touches one of an overlapping pair that one's lane", () => {
	assert.deepEqual(lanes([0, 60], [30, 90], [60, 120]), { a: "0/2", b: "1/2", c: "0/2" });
	assert.deepEqual(lanes([0, 90], [30, 60], [60, 120]), { a: "0/2", b: "1/2", c: "1/2" });
});

it("starts over with a block that touches the end of an overlapping group", () => {
	assert.deepEqual(lanes([0, 60], [0, 60], [60, 90]), { a: "0/2", b: "1/2", c: "0/1" });
	assert.deepEqual(lanes([0, 60], [30, 90], [90, 120]), { a: "0/2", b: "1/2", c: "0/1" });
	assert.deepEqual(lanes([0, 60], [30, 90], [90, 150], [120, 180]), { a: "0/2", b: "1/2", c: "0/2", d: "1/2" });
});

it("keeps a group open while its longest block lasts", () => {
	assert.deepEqual(lanes([0, 180], [30, 60], [90, 120], [170, 200]), { a: "0/2", b: "1/2", c: "1/2", d: "1/2" });
	assert.deepEqual(lanes([0, 60], [59, 120]), { a: "0/2", b: "1/2" });
});

it("keeps 2 px at the sides of a block alone, or of one not laid out", () => {
	const whole = { left: "2px", width: "calc(100% - 4px)" };
	assert.deepEqual(laneStyle({ lane: 0, lanes: 1 }), whole);
	assert.deepEqual(laneStyle(undefined), whole);
});

it("splits the width evenly, 2 px between the lanes", () => {
	assert.deepEqual(
		[0, 1].map((lane) => laneStyle({ lane, lanes: 2 })),
		[
			{ left: "calc(2px + 0 * (100% - 4px) / 2)", width: "calc((100% - 4px) / 2 - 2px)" },
			{ left: "calc(2px + 1 * (100% - 4px) / 2)", width: "calc((100% - 4px) / 2 - 2px)" },
		],
	);
	assert.deepEqual(laneStyle({ lane: 2, lanes: 3 }), {
		left: "calc(2px + 2 * (100% - 4px) / 3)",
		width: "calc((100% - 4px) / 3 - 2px)",
	});
});
