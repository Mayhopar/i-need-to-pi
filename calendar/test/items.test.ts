import assert from "node:assert/strict";
import { it } from "node:test";
import { atMinutes, dayKey } from "../dates.ts";
import {
	type AutomationItem,
	automationItem,
	type Item,
	menuOf,
	replanned,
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
