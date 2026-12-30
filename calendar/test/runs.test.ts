import assert from "node:assert/strict";
import { it } from "node:test";
import { addDays, atMinutes, wallMinutes } from "../dates.ts";
import { runsOn } from "../runs.ts";

process.env.TZ = "Europe/Berlin";

const TODAY = new Date(2027, 0, 5);
const TOMORROW = addDays(TODAY, 1);
const time = (hour: number, day = TODAY) => atMinutes(day, hour * 60);

/** The timed runs as their minutes of the day, the next one marked. */
function shown(day: Date, nextAt: number, every?: number) {
	const { timed, more } = runsOn(day, { nextAt, every });
	return { timed: timed.map((run) => `${wallMinutes(run.at) / 60}${run.next ? " next" : ""}`), more };
}

it("shows the next run and counts the rest of every 15 minutes from 10:00", () => {
	assert.deepEqual(runsOn(TODAY, { nextAt: time(10), every: 15 }), {
		timed: [{ at: time(10), next: true }],
		more: 55,
	});
	assert.deepEqual(runsOn(TOMORROW, { nextAt: time(10), every: 15 }), { timed: [], more: 96 });
});

it("shows every 6 hours at their times, four on a full day", () => {
	assert.deepEqual(shown(TODAY, time(6), 360), { timed: ["6 next", "12", "18"], more: 0 });
	assert.deepEqual(shown(TOMORROW, time(6), 360), { timed: ["0", "6", "12", "18"], more: 0 });
	assert.deepEqual(shown(TODAY, time(0), 360), { timed: ["0 next", "6", "12", "18"], more: 0 });
});

it("counts from the fifth run of a day on", () => {
	// Every 5 hours: 0, 5, 10, 15 and 20 o'clock, then 1, 6, 11, 16 and 21.
	assert.deepEqual(shown(TODAY, time(0), 300), { timed: ["0 next"], more: 4 });
	assert.deepEqual(shown(TOMORROW, time(0), 300), { timed: [], more: 5 });
	assert.deepEqual(shown(TODAY, time(5), 300), { timed: ["5 next", "10", "15", "20"], more: 0 });
	assert.deepEqual(shown(TODAY, time(4), 240), { timed: ["4 next"], more: 4 });
	assert.deepEqual(shown(TOMORROW, time(4), 240), { timed: [], more: 6 });
});

it("has nothing before the next run", () => {
	assert.deepEqual(runsOn(addDays(TODAY, -1), { nextAt: time(10), every: 15 }), { timed: [], more: 0 });
	assert.deepEqual(runsOn(TODAY, { nextAt: time(0, TOMORROW), every: 15 }), { timed: [], more: 0 });
});

it("knows only the next run of one that runs once, or whose interval is not known", () => {
	for (const every of [0, undefined]) {
		assert.deepEqual(shown(TODAY, time(10), every), { timed: ["10 next"], more: 0 });
		assert.deepEqual(shown(TODAY, time(0), every), { timed: ["0 next"], more: 0 });
		assert.deepEqual(shown(TOMORROW, time(10), every), { timed: [], more: 0 });
		assert.deepEqual(shown(TODAY, time(24), every), { timed: [], more: 0 });
	}
	assert.deepEqual(runsOn(TODAY, { every: 15 }), { timed: [], more: 0 });
});

it("gives a run at midnight to the day it starts", () => {
	assert.deepEqual(shown(TODAY, time(0), 1440), { timed: ["0 next"], more: 0 });
	assert.deepEqual(shown(TOMORROW, time(0), 1440), { timed: ["0"], more: 0 });
});

it("runs every 1440 minutes an hour later by the clock after the change", () => {
	const nextAt = Date.parse("2027-03-27T09:00:00Z");
	assert.deepEqual(shown(new Date(2027, 2, 27), nextAt, 1440), { timed: ["10 next"], more: 0 });
	assert.deepEqual(runsOn(new Date(2027, 2, 28), { nextAt, every: 1440 }), {
		timed: [{ at: Date.parse("2027-03-28T09:00:00Z"), next: false }],
		more: 0,
	});
	assert.deepEqual(shown(new Date(2027, 2, 28), nextAt, 1440), { timed: ["11"], more: 0 });
});

it("counts the hours a day really has", () => {
	assert.equal(runsOn(new Date(2027, 2, 28), { nextAt: time(10), every: 15 }).more, 92);
	assert.equal(runsOn(new Date(2027, 9, 31), { nextAt: time(10), every: 15 }).more, 100);
});

it("counts a day 300 days ahead", () => {
	assert.deepEqual(runsOn(addDays(TODAY, 300), { nextAt: time(10), every: 15 }), { timed: [], more: 96 });
	assert.deepEqual(shown(addDays(TODAY, 150), time(6), 720), { timed: ["7", "19"], more: 0 });
});

it("counts by arithmetic: ten thousand million runs ahead cost nothing", () => {
	// Far enough that a loop over the runs takes many seconds, or gives up with a wrong count.
	const far = new Date(21_000, 0, 5);
	const before = performance.now();
	const { timed, more } = runsOn(far, { nextAt: time(10), every: 1 });
	const took = performance.now() - before;
	assert.deepEqual([timed, more], [[], 1440]);
	assert.ok(took < 1000, `took ${took} ms`);
});
