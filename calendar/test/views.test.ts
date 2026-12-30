import assert from "node:assert/strict";
import { it } from "node:test";
import { dayKey } from "../dates.ts";
import {
	DAY_COUNT,
	DAY_COUNTS,
	daysOf,
	defaultView,
	step,
	titleOf,
	type View,
	viewOfKey,
	withoutWeekends,
} from "../views.ts";

process.env.TZ = "Europe/Berlin";

/** A Wednesday. */
const DATE = new Date(2027, 2, 31, 15);
const SATURDAY = new Date(2027, 3, 3);

/** The days as how many there are, the first and the last. */
const span = (days: readonly Date[]) => [days.length, ...[days[0], days.at(-1)].map((day) => day && dayKey(day))];

it("shows a day, the day between its neighbours, a week from Monday, and six weeks", () => {
	assert.deepEqual(daysOf("day", DATE), [new Date(2027, 2, 31)]);
	assert.deepEqual(daysOf("3day", DATE).map(dayKey), ["2027-03-30", "2027-03-31", "2027-04-01"]);
	assert.deepEqual(span(daysOf("week", DATE)), [7, "2027-03-29", "2027-04-04"]);
	assert.deepEqual(span(daysOf("month", DATE)), [42, "2027-03-01", "2027-04-11"]);
});

it("shows 2 to 9 days from the shown one, 4 until someone chooses", () => {
	assert.deepEqual([...DAY_COUNTS], [2, 3, 4, 5, 6, 7, 8, 9]);
	assert.equal(DAY_COUNT, 4);
	assert.deepEqual(span(daysOf("days", DATE, 2)), [2, "2027-03-31", "2027-04-01"]);
	assert.deepEqual(span(daysOf("days", DATE, 9)), [9, "2027-03-31", "2027-04-08"]);
	assert.deepEqual(span(daysOf("days", DATE)), [4, "2027-03-31", "2027-04-03"]);
});

it("drops weekends in a week and a month only", () => {
	const left = (view: View, date = DATE, count = 7) => withoutWeekends(view, daysOf(view, date, count));
	assert.deepEqual(span(left("week")), [5, "2027-03-29", "2027-04-02"]);
	assert.deepEqual(span(left("month")), [30, "2027-03-01", "2027-04-09"]);
	assert.deepEqual(left("day", SATURDAY), [SATURDAY]);
	assert.equal(left("3day", SATURDAY).length, 3);
	assert.equal(left("days").length, 7);
});

it("steps by a day and by a week, whatever the view, and by a month in a month", () => {
	const steps = (view: View) => ([-7, -1, 1, 7] as const).map((by) => dayKey(step(view, DATE, by)));
	for (const view of ["day", "3day", "week", "days"] as const)
		assert.deepEqual(steps(view), ["2027-03-24", "2027-03-30", "2027-04-01", "2027-04-07"], view);
	assert.equal(dayKey(step("month", DATE, 1)), "2027-04-30");
	assert.equal(dayKey(step("month", DATE, -1)), "2027-02-28");
	assert.equal(dayKey(step("month", new Date(2027, 0, 31), 1)), "2027-02-28");
});

it("is titled by the day, or by the shown day's month and year, in the reader's language", () => {
	const date = new Date(2026, 11, 30);
	assert.equal(titleOf("day", date, "en-US"), "Wed, Dec 30");
	for (const view of ["3day", "week", "days", "month"] as const)
		assert.equal(titleOf(view, date, "en-US"), "December 2026", view);
	assert.equal(titleOf("month", date, "de-DE"), "Dezember 2026");
});

it("chooses a view by its key", () => {
	for (const key of ["1", "d", "D"]) assert.deepEqual(viewOfKey(key), { view: "day" });
	for (const key of ["0", "w", "W"]) assert.deepEqual(viewOfKey(key), { view: "week" });
	for (const key of ["m", "M"]) assert.deepEqual(viewOfKey(key), { view: "month" });
	for (const count of DAY_COUNTS) assert.deepEqual(viewOfKey(String(count)), { view: "days", count });
	for (const key of ["", "a", "t", "10", "22", " ", "Delete", "Escape"]) assert.equal(viewOfKey(key), undefined, key);
});

it("starts with the view a pane has room for", () => {
	assert.deepEqual([0, 419, 420, 899, 900, 1600].map(defaultView), ["day", "day", "3day", "3day", "week", "week"]);
});
