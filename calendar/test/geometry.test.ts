import assert from "node:assert/strict";
import { it } from "node:test";
import { atMinutes, daysFrom } from "../dates.ts";
import { boxOf, DEFAULT_MINUTES, HOUR, minutesAt, minutesUnder, resized, STEP, segmentsOf, yOf } from "../geometry.ts";

process.env.TZ = "Europe/Berlin";

const at = (iso: string) => Date.parse(iso);
const SPRING = new Date(2027, 2, 28);
const AUTUMN = new Date(2027, 9, 31);
const DAY = new Date(2027, 0, 5);

it("has hours of 60 px, steps of 15 minutes and plans of 30", () => {
	assert.deepEqual([HOUR, STEP, DEFAULT_MINUTES], [60, 15, 30]);
	assert.deepEqual([0, 15, 90, 1440].map(yOf), [0, 15, 90, 1440]);
});

it("finds the nearest step under the pointer, never off the day", () => {
	assert.deepEqual([-10, -1, 0, 7, 8, 52, 53, 1440, 9999].map(minutesAt), [0, 0, 0, 0, 15, 45, 60, 1425, 1425]);
});

it("reads the minutes under the pointer as they are, within the day", () => {
	assert.deepEqual([-5, 0, 607, 1440, 1500].map(minutesUnder), [0, 0, 607, 1440, 1440]);
});

it("draws a block 1 px inside its time, at least 18 px tall", () => {
	assert.deepEqual(boxOf({ from: 600, to: 630 }), { top: 601, height: 28 });
	assert.deepEqual(boxOf({ from: 600, to: 615 }), { top: 601, height: 18 });
	assert.deepEqual(boxOf({ from: 600, to: 620 }), { top: 601, height: 18 });
	assert.deepEqual(boxOf({ from: 600, to: 621 }), { top: 601, height: 19 });
	assert.deepEqual(boxOf({ from: 0, to: 1440 }), { top: 1, height: 1438 });
});

it("draws a plan on its day alone", () => {
	const plan = { start: atMinutes(DAY, 600), minutes: 45 };
	assert.deepEqual(segmentsOf(plan, daysFrom(new Date(2027, 0, 4), 3)), [
		{ day: DAY, from: 600, to: 645, first: true, last: true },
	]);
	assert.deepEqual(segmentsOf(plan, [new Date(2027, 0, 6)]), []);
});

it("draws a plan over midnight in two parts, and only the part that is shown", () => {
	const plan = { start: atMinutes(DAY, 1410), minutes: 60 };
	const [one, two] = daysFrom(DAY, 2) as [Date, Date];
	const parts = [
		{ day: one, from: 1410, to: 1440, first: true, last: false },
		{ day: two, from: 0, to: 30, first: false, last: true },
	];
	assert.deepEqual(segmentsOf(plan, [one, two]), parts);
	assert.deepEqual(segmentsOf(plan, [two]), parts.slice(1));
});

it("ends a plan until midnight on its own day", () => {
	assert.deepEqual(segmentsOf({ start: atMinutes(DAY, 1410), minutes: 30 }, daysFrom(DAY, 2)), [
		{ day: DAY, from: 1410, to: 1440, first: true, last: true },
	]);
});

it("draws a plan from midnight on the day it starts alone", () => {
	const next = new Date(2027, 0, 6);
	assert.deepEqual(segmentsOf({ start: atMinutes(next, 0), minutes: 30 }, daysFrom(DAY, 3)), [
		{ day: next, from: 0, to: 30, first: true, last: true },
	]);
});

it("draws 60 minutes from 00:30Z on the 23 hour day from 90 to 210", () => {
	assert.deepEqual(segmentsOf({ start: at("2027-03-28T00:30:00Z"), minutes: 60 }, [SPRING]), [
		{ day: SPRING, from: 90, to: 210, first: true, last: true },
	]);
});

it("keeps a block 15 minutes tall where the clock went back over its end", () => {
	// 02:45 to the second 02:15, and 02:30 to the second 02:30.
	for (const [start, minutes, from] of [
		["2027-10-31T00:45:00Z", 30, 165],
		["2027-10-31T00:30:00Z", 60, 150],
	] as const) {
		const [part] = segmentsOf({ start: at(start), minutes }, [AUTUMN]);
		assert.deepEqual([part?.from, part?.to], [from, from + 15]);
	}
});

it("resizes by elapsed minutes on the 23 hour day", () => {
	const plan = { start: at("2027-03-28T00:30:00Z"), minutes: 60 };
	assert.equal(atMinutes(SPRING, 240), at("2027-03-28T02:00:00Z"));
	assert.deepEqual(resized(plan, "end", atMinutes(SPRING, 240)), { start: plan.start, minutes: 90 });
});

it("resizes to 210 minutes with the end at 04:00 on the 25 hour day", () => {
	const plan = { start: at("2027-10-30T23:30:00Z"), minutes: 60 };
	assert.equal(atMinutes(AUTUMN, 240), at("2027-10-31T03:00:00Z"));
	assert.deepEqual(resized(plan, "end", atMinutes(AUTUMN, 240)), { start: plan.start, minutes: 210 });
});

it("resizes by the start with the end staying", () => {
	const plan = { start: atMinutes(DAY, 600), minutes: 60 };
	assert.deepEqual(resized(plan, "start", atMinutes(DAY, 570)), { start: atMinutes(DAY, 570), minutes: 90 });
	assert.deepEqual(resized(plan, "start", atMinutes(DAY, 630)), { start: atMinutes(DAY, 630), minutes: 30 });
});

it("never makes a plan shorter than 15 minutes or longer than 1440", () => {
	const plan = { start: atMinutes(DAY, 600), minutes: 60 };
	const end = atMinutes(DAY, 660);
	assert.deepEqual(resized(plan, "end", atMinutes(DAY, 500)), { start: plan.start, minutes: 15 });
	assert.deepEqual(resized(plan, "end", plan.start + 1441 * 60_000), { start: plan.start, minutes: 1440 });
	assert.deepEqual(resized(plan, "start", atMinutes(DAY, 700)), { start: end - 15 * 60_000, minutes: 15 });
	assert.deepEqual(resized(plan, "start", end - 2000 * 60_000), { start: end - 1440 * 60_000, minutes: 1440 });
});
