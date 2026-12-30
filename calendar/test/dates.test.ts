import assert from "node:assert/strict";
import { it } from "node:test";
import {
	addDays,
	addMonths,
	atMinutes,
	dayKey,
	daysFrom,
	monthGrid,
	sameDay,
	startOfDay,
	wallMinutes,
	weekOf,
} from "../dates.ts";

process.env.TZ = "Europe/Berlin";

const iso = (at: number) => new Date(at).toISOString();

it("starts a day at its 00:00 and names it by the local calendar", () => {
	const late = new Date(2027, 2, 28, 23, 59);
	assert.equal(startOfDay(late).getTime(), new Date(2027, 2, 28).getTime());
	assert.equal(dayKey(late), "2027-03-28");
	assert.equal(dayKey(new Date("2027-01-04T23:30:00Z")), "2027-01-05");
});

it("adds days over the clock changes, always to 00:00", () => {
	for (const day of [new Date(2027, 2, 28), new Date(2027, 9, 31)]) {
		const next = addDays(day, 1);
		assert.deepEqual([next.getHours(), next.getMinutes()], [0, 0]);
		assert.equal(sameDay(next, day), false);
		assert.equal(addDays(next, -1).getTime(), day.getTime());
	}
	assert.equal(dayKey(addDays(new Date(2027, 11, 31, 15), 1)), "2028-01-01");
	assert.deepEqual(daysFrom(new Date(2027, 1, 27), 3).map(dayKey), ["2027-02-27", "2027-02-28", "2027-03-01"]);
});

it("adds months, clamped to the month's last day", () => {
	assert.equal(dayKey(addMonths(new Date(2027, 0, 31), 1)), "2027-02-28");
	assert.equal(dayKey(addMonths(new Date(2028, 0, 31), 1)), "2028-02-29");
	assert.equal(dayKey(addMonths(new Date(2027, 2, 31), -1)), "2027-02-28");
	assert.equal(dayKey(addMonths(new Date(2027, 11, 15), 1)), "2028-01-15");
	assert.equal(dayKey(addMonths(new Date(2027, 0, 15), -1)), "2026-12-15");
});

it("tells the same day by year, month and day", () => {
	assert.equal(sameDay(new Date(2027, 0, 5), new Date(2027, 0, 5, 23, 59)), true);
	assert.equal(sameDay(new Date(2027, 0, 5), new Date(2027, 0, 6)), false);
	assert.equal(sameDay(new Date(2027, 0, 5), new Date(2027, 1, 5)), false);
	assert.equal(sameDay(new Date(2027, 0, 5), new Date(2028, 0, 5)), false);
});

it("has weeks from Monday, for a Monday and for a Sunday", () => {
	const week = ["22", "23", "24", "25", "26", "27", "28"].map((day) => `2027-03-${day}`);
	assert.deepEqual(weekOf(new Date(2027, 2, 22)).map(dayKey), week);
	assert.deepEqual(weekOf(new Date(2027, 2, 28, 18)).map(dayKey), week);
});

it("has a month of 42 days from a Monday", () => {
	const february = monthGrid(new Date(2027, 1, 17)).map(dayKey);
	assert.deepEqual([february.length, february[0], february[41]], [42, "2027-02-01", "2027-03-14"]);
	const august = monthGrid(new Date(2027, 7, 31)).map(dayKey);
	assert.deepEqual([august.length, august[0], august[41]], [42, "2027-07-26", "2027-09-05"]);
	assert.equal(new Set(monthGrid(new Date(2027, 9, 1)).map(dayKey)).size, 42);
});

it("puts 02:30 on the 23 hour day at 01:30Z, which reads 03:30", () => {
	const at = atMinutes(new Date(2027, 2, 28), 150);
	assert.equal(iso(at), "2027-03-28T01:30:00.000Z");
	assert.equal(wallMinutes(at), 210);
});

it("puts 02:30 on the 25 hour day at the first of the two", () => {
	const at = atMinutes(new Date(2027, 9, 31), 150);
	assert.equal(iso(at), "2027-10-31T00:30:00.000Z");
	assert.equal(wallMinutes(at), 150);
	assert.equal(wallMinutes(at + 3_600_000), 150);
});

it("ends a day at the next one's 00:00, and reaches the day before below 0", () => {
	for (const [day, hours] of [
		[new Date(2027, 2, 27), 24],
		[new Date(2027, 2, 28), 23],
		[new Date(2027, 9, 31), 25],
	] as const) {
		assert.equal(atMinutes(day, 0), day.getTime());
		assert.equal(atMinutes(day, 1440), addDays(day, 1).getTime());
		assert.equal(atMinutes(day, 1440) - atMinutes(day, 0), hours * 3_600_000);
		assert.equal(atMinutes(day, -30), atMinutes(addDays(day, -1), 1410));
	}
});

it("holds in other zones on their change days", () => {
	try {
		process.env.TZ = "America/New_York";
		assert.equal(iso(atMinutes(new Date(2027, 2, 14), 150)), "2027-03-14T07:30:00.000Z");
		assert.equal(iso(atMinutes(new Date(2027, 10, 7), 90)), "2027-11-07T05:30:00.000Z");
		process.env.TZ = "Pacific/Auckland";
		assert.equal(iso(atMinutes(new Date(2027, 8, 26), 150)), "2027-09-25T14:30:00.000Z");
		assert.equal(iso(atMinutes(new Date(2027, 3, 4), 150)), "2027-04-03T13:30:00.000Z");
	} finally {
		process.env.TZ = "Europe/Berlin";
	}
});
