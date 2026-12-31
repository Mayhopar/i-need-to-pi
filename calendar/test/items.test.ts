import assert from "node:assert/strict";
import { it } from "node:test";
import { addDays, atMinutes, dayKey } from "../dates.ts";
import {
	type AutomationItem,
	automationItem,
	entriesOn,
	frequentOn,
	type Item,
	menuOf,
	moved,
	piecesOn,
	replanned,
	rescheduled,
	type TaskItem,
	taskItem,
	titleOf,
} from "../items.ts";

process.env.TZ = "Europe/Berlin";

const TODAY = new Date(2027, 0, 5);
const NOW = atMinutes(TODAY, 720);
const HOUR = 60;

const task = (id: string, at?: number, over: Partial<TaskItem> = {}): TaskItem => ({
	kind: "task",
	key: `task:${id}`,
	id,
	title: id,
	done: false,
	...(at === undefined ? {} : { plan: { start: at, minutes: 30 } }),
	...over,
});

const automation = (id: string, over: Partial<AutomationItem> = {}): AutomationItem => ({
	kind: "automation",
	key: `automation:${id}`,
	id,
	workspace: "w",
	name: id,
	phase: "waiting",
	once: false,
	failed: false,
	...over,
});

/** The planned groups as their heading and their rows' titles. */
const planned = (items: readonly Item[]) =>
	menuOf(items, NOW).planned.map(({ heading, rows }) => [
		heading === "earlier" ? heading : dayKey(heading),
		...rows.map(titleOf),
	]);

it("groups tasks and automations by day, by time and then by title", () => {
	assert.deepEqual(
		planned([
			task("tomorrow", atMinutes(TODAY, 1440)),
			task("b", atMinutes(TODAY, 15 * HOUR)),
			automation("a", { nextAt: atMinutes(TODAY, 15 * HOUR) }),
			automation("first", { nextAt: atMinutes(TODAY, 14 * HOUR) }),
			task("last", atMinutes(TODAY, 1439)),
		]),
		[
			["2027-01-05", "first", "a", "b", "last"],
			["2027-01-06", "tomorrow"],
		],
	);
});

it("puts all days before today under one heading, first; earlier today is today", () => {
	assert.deepEqual(
		planned([
			task("midnight", atMinutes(TODAY, 0)),
			task("yesterday", atMinutes(TODAY, -1)),
			task("long ago", atMinutes(new Date(2026, 10, 1), 0)),
		]),
		[
			["earlier", "long ago", "yesterday"],
			["2027-01-05", "midnight"],
		],
	);
});

it("heads a day with its 00:00", () => {
	const [group] = menuOf([task("a", atMinutes(TODAY, 900))], NOW).planned;
	assert.deepEqual(group?.heading, TODAY);
});

it("keeps tasks without a plan in the given order, and done ones nowhere", () => {
	const menu = menuOf(
		[task("z"), task("done, planned", NOW, { done: true }), task("a"), task("done", undefined, { done: true })],
		NOW,
	);
	assert.deepEqual(menu.toPlan.map(titleOf), ["z", "a"]);
	assert.deepEqual([menu.planned, menu.quiet], [[], []]);
});

it("keeps paused and done automations, and those without a summary, quiet, even with a next run", () => {
	const quiet = [
		automation("paused", { phase: "paused", nextAt: NOW }),
		automation("done", { phase: "done", nextAt: NOW }),
		automation("new", { phase: null }),
	];
	assert.deepEqual(menuOf(quiet, NOW), { planned: [], toPlan: [], quiet });
});

it("takes one that waits without a time as due now", () => {
	assert.deepEqual(planned([automation("due")]), [["2027-01-05", "due"]]);
});

it("takes a card as a task, done where its column is", () => {
	const plan = { start: NOW, minutes: 45 };
	assert.deepEqual(
		taskItem({ id: "a", title: "Write", column: "review", plan }),
		task("a", NOW, { title: "Write", plan }),
	);
	assert.equal(taskItem({ id: "a", title: "Write", column: "done" }).done, true);
	assert.equal(taskItem({ id: "a", title: "Write", column: "done" }).plan, undefined);
});

it("takes an automation's row with its chat and its interval, which one that runs once has not", () => {
	const row = { id: "a", workspace: "w", name: "News" };
	const summary = { phase: "waiting", nextAt: NOW, once: false, failed: true } as const;
	assert.deepEqual(
		automationItem({ ...row, summary }, { chat: "Issues", every: 90 }),
		automation("a", { name: "News", chat: "Issues", nextAt: NOW, every: 90, failed: true }),
	);
	const every = (once: boolean, known?: number) =>
		automationItem({ ...row, summary: { ...summary, once } }, { every: known }).every;
	assert.deepEqual([every(true), every(false), every(false, 15)], [0, undefined, 15]);
	// What it says itself is newer than the list; 0 is no run.
	const next = (nextAt?: number) => automationItem({ ...row, summary }, { nextAt }).nextAt;
	assert.deepEqual([next(5), next(0), next()], [5, NOW, NOW]);
	const unheard = automationItem({ ...row, summary: null }, {});
	assert.deepEqual([unheard.phase, unheard.nextAt, unheard.failed], [null, undefined, false]);
});

it("changes one card's plan and leaves the others as they are", () => {
	const cards = [{ id: "a", plan: { start: 1, minutes: 15 } }, { id: "b" }];
	const plan = { start: 2, minutes: 30 };
	const [a, b] = replanned(cards, { task: "a", plan: null });
	assert.deepEqual([a?.id, a?.plan], ["a", undefined]);
	assert.equal(b, cards[1]);
	assert.deepEqual(replanned(cards, { task: "b", plan }), [cards[0], { id: "b", plan }]);
	assert.deepEqual(replanned(cards, { task: "gone", plan }), cards);
});

/** The pieces on the day `days` from today: whose, from and to when, and whether they follow from the next run. */
const pieces = (items: readonly Item[], days = 0) =>
	piecesOn(addDays(TODAY, days), items).map(({ item, from, to, computed }) => [titleOf(item), from, to, computed]);

it("draws tasks with a plan, done ones too, and the runs of automations that wait, by time", () => {
	const items = [
		task("late", atMinutes(TODAY, 15 * HOUR)),
		task("done", atMinutes(TODAY, 14 * HOUR), { done: true }),
		task("no plan"),
		automation("six", { nextAt: atMinutes(TODAY, 9 * HOUR), every: 360 }),
		automation("paused", { phase: "paused", nextAt: atMinutes(TODAY, 9 * HOUR), every: 360 }),
		automation("unknown"),
	];
	assert.deepEqual(pieces(items), [
		["six", 540, 570, false],
		["done", 840, 870, false],
		["late", 900, 930, false],
		["six", 900, 930, true],
		["six", 1260, 1290, true],
	]);
	assert.deepEqual(pieces(items, 1).length, 4);
	assert.deepEqual(pieces(items, -1), []);
});

it("draws what goes over midnight on both days, a run too", () => {
	const items = [
		task("night", atMinutes(TODAY, 1410), { plan: { start: atMinutes(TODAY, 1410), minutes: 60 } }),
		automation("run", { nextAt: atMinutes(TODAY, 1425), every: 1440 }),
	];
	assert.deepEqual(pieces(items), [
		["night", 1410, 1440, false],
		["run", 1425, 1440, false],
	]);
	assert.deepEqual(pieces(items, 1), [
		["run", 0, 15, false],
		["night", 0, 30, false],
		["run", 1425, 1440, true],
	]);
	const keys = piecesOn(addDays(TODAY, 1), items).map(({ key }) => key);
	assert.equal(new Set(keys).size, keys.length);
});

it("has an automation that runs very often once a day apart, and its next run at its time", () => {
	const items = [
		automation("often", { nextAt: atMinutes(TODAY, 10 * HOUR), every: 15 }),
		automation("six", { nextAt: atMinutes(TODAY, 0), every: 360 }),
		automation("paused", { phase: "paused", nextAt: atMinutes(TODAY, 0), every: 15 }),
	];
	const often = (days: number) => frequentOn(addDays(TODAY, days), items).map(titleOf);
	assert.deepEqual([often(-1), often(0), often(1)], [[], ["often"], ["often"]]);
	assert.deepEqual(
		pieces(items).filter(([title]) => title === "often"),
		[["often", 600, 630, false]],
	);
	assert.deepEqual(
		pieces(items, 1).filter(([title]) => title === "often"),
		[],
	);
});

/** The entries on the day `days` from today: whose, and whether they follow from the next run. */
const entries = (items: readonly Item[], days = 0) =>
	entriesOn(addDays(TODAY, days), items).map(({ item, computed, frequent }) => [titleOf(item), computed, frequent]);

it("lists a day of a month with its tasks first, each kind by time, done tasks too", () => {
	const items = [
		automation("early", { nextAt: atMinutes(TODAY, 7 * HOUR), every: 0 }),
		task("late", atMinutes(TODAY, 15 * HOUR)),
		automation("earlier", { nextAt: atMinutes(TODAY, 6 * HOUR), every: 0 }),
		task("done", atMinutes(TODAY, 14 * HOUR), { done: true }),
		task("no plan"),
		automation("paused", { phase: "paused", nextAt: atMinutes(TODAY, 9 * HOUR) }),
	];
	assert.deepEqual(entries(items), [
		["done", false, false],
		["late", false, false],
		["earlier", false, false],
		["early", false, false],
	]);
	assert.deepEqual([entries(items, -1), entries(items, 1)], [[], []]);
});

it("lists an automation once a day of a month, however often it runs, and on no day it does not start on", () => {
	const items = [
		automation("six", { nextAt: atMinutes(TODAY, 9 * HOUR), every: 360 }),
		automation("often", { nextAt: atMinutes(TODAY, 10 * HOUR), every: 15 }),
		automation("night", { nextAt: atMinutes(TODAY, 1425), every: 0 }),
	];
	assert.deepEqual(entries(items), [
		["six", false, false],
		["often", false, true],
		["night", false, false],
	]);
	assert.deepEqual(entries(items, 1), [
		["often", true, true],
		["six", true, false],
	]);
	assert.deepEqual(entries(items, -1), []);
	// A task goes on over midnight as on the hour grid.
	const night = [task("train", 0, { plan: { start: atMinutes(TODAY, 1410), minutes: 60 } })];
	assert.deepEqual([entries(night), entries(night, 1)], [[["train", false, false]], [["train", false, false]]]);
});

it("shows a task in the column it was moved to", () => {
	const cards = [
		{ id: "a", column: "review" },
		{ id: "b", column: "review" },
	];
	assert.deepEqual(moved(cards, { task: "a", column: "done" }), [{ id: "a", column: "done" }, cards[1]]);
});

it("shows one automation's next run where it was moved", () => {
	const items = [automation("a", { nextAt: 1, every: 15 }), automation("b", { nextAt: 2 })];
	assert.deepEqual(rescheduled(items, { automation: "a", next: 9 }), [{ ...items[0], nextAt: 9 }, items[1]]);
});
