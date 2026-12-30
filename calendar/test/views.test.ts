import assert from "node:assert/strict";
import { it } from "node:test";
import { dayKey } from "../dates.ts";
import { daysOf, defaultView, step } from "../views.ts";

process.env.TZ = "Europe/Berlin";

/** A Wednesday. */
const DATE = new Date(2027, 2, 31, 15);

it("shows a day, three days from the shown one, a week from Monday, and six weeks", () => {
	assert.deepEqual(daysOf("day", DATE), [new Date(2027, 2, 31)]);
	assert.deepEqual(daysOf("days", DATE).map(dayKey), ["2027-03-31", "2027-04-01", "2027-04-02"]);
	const week = daysOf("week", DATE).map(dayKey);
	assert.deepEqual([week.length, week[0], week[6]], [7, "2027-03-29", "2027-04-04"]);
	const month = daysOf("month", DATE).map(dayKey);
	assert.deepEqual([month.length, month[0], month[41]], [42, "2027-03-01", "2027-04-11"]);
});

it("steps by a day, three days, a week and a month, both ways", () => {
	const both = (view: Parameters<typeof step>[0]) => [dayKey(step(view, DATE, -1)), dayKey(step(view, DATE, 1))];
	assert.deepEqual(both("day"), ["2027-03-30", "2027-04-01"]);
	assert.deepEqual(both("days"), ["2027-03-28", "2027-04-03"]);
	assert.deepEqual(both("week"), ["2027-03-24", "2027-04-07"]);
	assert.deepEqual(both("month"), ["2027-02-28", "2027-04-30"]);
});

it("starts with the view a pane has room for", () => {
	assert.deepEqual([0, 419, 420, 899, 900, 1600].map(defaultView), ["day", "day", "days", "days", "week", "week"]);
});
