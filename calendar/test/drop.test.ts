import assert from "node:assert/strict";
import { it } from "node:test";
import { addDays, atMinutes } from "../dates.ts";
import { type Dragged, dropOf, grabOf, landingOf, type Target } from "../drop.ts";
import { minutesUnder } from "../geometry.ts";
import type { AutomationItem, TaskItem } from "../items.ts";
import { resizedTo } from "../resize.ts";

process.env.TZ = "Europe/Berlin";

const TODAY = new Date(2027, 0, 5);
const TOMORROW = addDays(TODAY, 1);
const NOW = atMinutes(TODAY, 720);
const NOTHING = { kind: "nothing" };
const PAST = { kind: "refused", why: "past" };

const open: TaskItem = { kind: "task", key: "task:t", id: "t", title: "Write", done: false };
const plannedAt = (start: number, minutes = 90): TaskItem => ({ ...open, plan: { start, minutes } });
const waiting = (nextAt: number, every = 0): AutomationItem => ({
	kind: "automation",
	key: "automation:a",
	id: "a",
	workspace: "w",
	name: "Report",
	phase: "waiting",
	nextAt,
	every,
	once: every === 0,
	failed: false,
});

const drag = (item: Dragged["item"], from: Dragged["from"] = "grid", grab = 0): Dragged => ({ item, from, grab });
const time = (day: Date, minutes: number): Target => ({ kind: "time", day, minutes });
const month = (day: Date): Target => ({ kind: "day", day });
const menu = (section: "planned" | "toPlan"): Target => ({ kind: "menu", section });

it("plans an unplanned task for 30 minutes where it is dropped, from the menu and from the board", () => {
	for (const from of ["menu", "board"] as const)
		assert.deepEqual(dropOf(drag(open, from), time(TODAY, 615), NOW), {
			kind: "plan",
			task: open,
			plan: { start: atMinutes(TODAY, 615), minutes: 30 },
		});
});

it("keeps a planned task's length, wherever it comes from", () => {
	const task = plannedAt(atMinutes(TODAY, 600));
	for (const from of ["grid", "menu", "board"] as const)
		assert.deepEqual(dropOf(drag(task, from), time(TOMORROW, 480), NOW), {
			kind: "plan",
			task,
			plan: { start: atMinutes(TOMORROW, 480), minutes: 90 },
		});
});

it("plans a task in the past too", () => {
	assert.equal(dropOf(drag(open, "menu"), time(TODAY, 0), NOW).kind, "plan");
});

it("counts from where it was grabbed, on the grid's steps and over midnight", () => {
	const start = (minutes: number, grab: number) => {
		const drop = dropOf(drag(plannedAt(atMinutes(TODAY, 1410), 60), "grid", grab), time(TOMORROW, minutes), NOW);
		return drop.kind === "plan" ? drop.plan.start : drop.kind;
	};
	assert.equal(start(600, 45), atMinutes(TOMORROW, 555));
	assert.equal(start(600, 40), atMinutes(TOMORROW, 555));
	// 23:30 for 60 minutes, grabbed at 00:15 in its second part: an hour later, then back where it was, then earlier.
	assert.equal(start(75, 45), atMinutes(TOMORROW, 30));
	assert.equal(start(15, 45), "nothing");
	assert.equal(start(0, 45), atMinutes(TODAY, 1395));
});

it("snaps the block's top once, not the pointer first", () => {
	const drop = dropOf(drag(plannedAt(atMinutes(TODAY, 840)), "grid", 7), time(TODAY, minutesUnder(608)), NOW);
	assert.equal(drop.kind === "plan" && drop.plan.start, atMinutes(TODAY, 600));
});

it("never starts at 24:00: the day's last step is 23:45", () => {
	for (const minutes of [1433, 1440])
		assert.deepEqual(dropOf(drag(open, "menu"), time(TODAY, minutes), NOW), {
			kind: "plan",
			task: open,
			plan: { start: atMinutes(TODAY, 1425), minutes: 30 },
		});
	const automation = waiting(atMinutes(TOMORROW, 600));
	assert.deepEqual(dropOf(drag(automation), time(TODAY, 1440), NOW), {
		kind: "next",
		automation,
		next: atMinutes(TODAY, 1425),
	});
});

it("counts where it was grabbed from its start, in its part on a later day and over the clock change too", () => {
	assert.equal(grabOf(atMinutes(TODAY, 600), TODAY, 607), 7);
	assert.equal(grabOf(atMinutes(TODAY, 1410), TOMORROW, 15), 45);
	assert.equal(grabOf(atMinutes(new Date(2027, 2, 27), 1410), new Date(2027, 2, 28), 240), 270);
});

it("moves a task taken by its part on the next day of a month as far as the pointer went", () => {
	const task = plannedAt(atMinutes(TODAY, 1410), 60);
	const taken = drag(task, "grid", grabOf(atMinutes(TODAY, 1410), TOMORROW, 1410));
	assert.deepEqual(dropOf(taken, month(TOMORROW), NOW), NOTHING);
	assert.deepEqual(dropOf(taken, month(addDays(TODAY, 3)), NOW), {
		kind: "plan",
		task,
		plan: { start: atMinutes(addDays(TODAY, 2), 1410), minutes: 60 },
	});
});

it("previews where a drop would lie: also where it is now, or where it is refused, and nowhere on the menu", () => {
	const task = plannedAt(atMinutes(TODAY, 600));
	assert.deepEqual(landingOf(drag(task), time(TODAY, 600)), task.plan);
	assert.deepEqual(landingOf(drag(open, "menu"), time(TODAY, 608)), { start: atMinutes(TODAY, 615), minutes: 30 });
	const automation = waiting(atMinutes(TOMORROW, 600), 15);
	assert.deepEqual(landingOf(drag(automation), time(TODAY, 60)), { start: atMinutes(TODAY, 60), minutes: 30 });
	assert.equal(landingOf(drag({ ...automation, phase: "paused" }), time(TODAY, 60)), undefined);
	assert.equal(landingOf(drag(task), menu("toPlan")), undefined);
});

it("drags an edge to the grid's steps, 15 minutes at least, from midnight to midnight of its day", () => {
	const plan = { start: atMinutes(TODAY, 600), minutes: 90 };
	const end = (minutes: number, grab = 0) => resizedTo(plan, { edge: "end", day: TODAY, grab }, minutes);
	const start = (minutes: number, grab = 0) => resizedTo(plan, { edge: "start", day: TODAY, grab }, minutes);
	assert.deepEqual(end(722), { start: plan.start, minutes: 120 });
	assert.deepEqual(end(716, -4), { start: plan.start, minutes: 120 });
	assert.deepEqual(end(300), { start: plan.start, minutes: 15 });
	assert.deepEqual(end(1440), { start: plan.start, minutes: 840 });
	assert.deepEqual(start(544, 4), { start: atMinutes(TODAY, 540), minutes: 150 });
	assert.deepEqual(start(1200), { start: atMinutes(TODAY, 675), minutes: 15 });
	assert.deepEqual(start(0, 5), { start: atMinutes(TODAY, 0), minutes: 690 });
	// The clock goes from 02:00 to 03:00 meanwhile: an hour less.
	const day = new Date(2027, 2, 28);
	const night = { start: atMinutes(day, 60), minutes: 30 };
	assert.equal(resizedTo(night, { edge: "end", day, grab: 0 }, 240).minutes, 120);
});

it("does nothing at the same time again", () => {
	const at = atMinutes(TOMORROW, 600);
	for (const item of [plannedAt(at), waiting(at), waiting(at, 15)]) {
		assert.deepEqual(dropOf(drag(item), time(TOMORROW, 600), NOW), NOTHING);
		assert.deepEqual(dropOf(drag(item), month(TOMORROW), NOW), NOTHING);
	}
});

it("moves what is dropped near its time: a step, a minute or a millisecond is not the same time", () => {
	const at = atMinutes(TOMORROW, 600);
	for (const off of [-15 * 60_000, -7 * 60_000, -60_000, -1, 1, 30_000, 60_000, 7 * 60_000, 15 * 60_000]) {
		const task = plannedAt(at + off);
		assert.deepEqual(dropOf(drag(task), time(TOMORROW, 600), NOW), {
			kind: "plan",
			task,
			plan: { start: at, minutes: 90 },
		});
		const automation = waiting(at + off, 15);
		assert.deepEqual(dropOf(drag(automation), time(TOMORROW, 600), NOW), { kind: "next", automation, next: at });
	}
});

it("leaves an item in the hour the clock repeats where it is, at its second reading too", () => {
	const day = new Date(2027, 9, 31);
	const second = plannedAt(Date.parse("2027-10-31T01:30:00Z"));
	assert.deepEqual(dropOf(drag(second), time(day, 150), NOW), NOTHING);
	assert.deepEqual(dropOf(drag(second), month(day), NOW), NOTHING);
});

it("puts a drop into the missing hour an hour later, and into the double hour at the first", () => {
	for (const [day, start] of [
		[new Date(2027, 2, 28), "2027-03-28T01:30:00Z"],
		[new Date(2027, 9, 31), "2027-10-31T00:30:00Z"],
	] as const)
		assert.deepEqual(dropOf(drag(open, "menu"), time(day, 150), NOW), {
			kind: "plan",
			task: open,
			plan: { start: Date.parse(start), minutes: 30 },
		});
});

it("puts an unplanned task at 09:00 of a month's day, whatever the grab", () => {
	assert.deepEqual(dropOf(drag(open, "menu", 20), month(TOMORROW), NOW), {
		kind: "plan",
		task: open,
		plan: { start: atMinutes(TOMORROW, 540), minutes: 30 },
	});
});

it("keeps the wall clock time on a month's day, over the clock change too", () => {
	const task = plannedAt(Date.parse("2027-03-27T09:00:00Z"));
	const next = Date.parse("2027-03-28T08:00:00Z");
	assert.deepEqual(dropOf(drag(task, "grid", 20), month(new Date(2027, 2, 28)), NOW), {
		kind: "plan",
		task,
		plan: { start: next, minutes: 90 },
	});
	const automation = waiting(Date.parse("2027-03-27T09:00:00Z"), 1440);
	assert.deepEqual(dropOf(drag(automation), month(new Date(2027, 2, 28)), NOW), { kind: "next", automation, next });
});

it("keeps the seconds of a next run on a month's day", () => {
	const automation = waiting(atMinutes(TODAY, 900) + 12_345);
	assert.deepEqual(dropOf(drag(automation), month(TODAY), NOW), NOTHING);
	assert.deepEqual(dropOf(drag(automation), month(TOMORROW), NOW), {
		kind: "next",
		automation,
		next: atMinutes(TOMORROW, 900) + 12_345,
	});
});

it("refuses an automation less than a minute ahead, once or repeating", () => {
	const at = atMinutes(TODAY, 780);
	for (const automation of [waiting(atMinutes(TOMORROW, 600)), waiting(atMinutes(TOMORROW, 600), 15)]) {
		const drop = (now: number) => dropOf(drag(automation), time(TODAY, 780), now);
		assert.deepEqual(drop(at - 60_000), { kind: "next", automation, next: at });
		assert.deepEqual(drop(at - 59_999), PAST);
		assert.deepEqual(drop(at), PAST);
		assert.deepEqual(drop(at + 86_400_000), PAST);
		assert.deepEqual(dropOf(drag(automation), month(addDays(TODAY, -1)), NOW), PAST);
	}
});

it("moves only a next run: nothing for an automation that waits for none", () => {
	const automation = waiting(atMinutes(TOMORROW, 600), 15);
	for (const item of [
		{ ...automation, phase: "paused" as const },
		{ ...automation, phase: "done" as const },
		{ ...automation, phase: null },
		{ ...automation, nextAt: undefined },
	]) {
		assert.deepEqual(dropOf(drag(item, "menu"), time(TOMORROW, 660), NOW), NOTHING);
		assert.deepEqual(dropOf(drag(item, "menu"), month(addDays(TODAY, 3)), NOW), NOTHING);
	}
});

it("takes a planned task off by the menu: from the grid anywhere, from the menu only onto To plan", () => {
	const task = plannedAt(atMinutes(TODAY, 600));
	const off = { kind: "unplan", task };
	assert.deepEqual(dropOf(drag(task, "grid"), menu("planned"), NOW), off);
	assert.deepEqual(dropOf(drag(task, "grid"), menu("toPlan"), NOW), off);
	assert.deepEqual(dropOf(drag(task, "menu"), menu("toPlan"), NOW), off);
	assert.deepEqual(dropOf(drag(task, "menu"), menu("planned"), NOW), NOTHING);
	assert.deepEqual(dropOf(drag(task, "board"), menu("toPlan"), NOW), NOTHING);
	assert.deepEqual(dropOf(drag(task, "board"), menu("planned"), NOW), NOTHING);
});

it("does nothing with an unplanned task or an automation on the menu", () => {
	for (const from of ["menu", "grid", "board"] as const)
		for (const section of ["planned", "toPlan"] as const) {
			assert.deepEqual(dropOf(drag(open, from), menu(section), NOW), NOTHING);
			assert.deepEqual(dropOf(drag(waiting(atMinutes(TOMORROW, 600)), from), menu(section), NOW), NOTHING);
		}
});
