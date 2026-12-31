// What dropping an item does, with nothing of Pi in it: the preview and the drop both ask here, and the page only
// carries out the answer.

import { addDays, atMinutes, daysBetween, wallMinutes } from "./dates.ts";
import { DEFAULT_MINUTES, type Plan, STEP, snapped } from "./geometry.ts";
import { type AutomationItem, type Item, spanOf, type TaskItem } from "./items.ts";

/**
 * An automation takes a next run no sooner than this (the plugin's own `ONCE_LEAD_MS`, which test/vendor.test.ts holds
 * it to). One that repeats would run at once, so it is refused here.
 */
export const SOONEST = 60_000;
/** Where a task without a time lands on a day of the month view: 09:00. */
const MORNING = 9 * 60;
/** The last start of a day: 24:00 is the next one's. */
const LAST = 24 * 60 - STEP;

/** What is dragged and from where; `grab`: how many minutes below its start it was taken. */
export type Dragged = { readonly item: Item; readonly from: "menu" | "grid" | "board"; readonly grab: number };

export type Target =
	/** The hour grid, at the pointer; `minutes` as they are (`minutesUnder`), since the start is what snaps. */
	| { readonly kind: "time"; readonly day: Date; readonly minutes: number }
	/** A day of the month view. */
	| { readonly kind: "day"; readonly day: Date }
	| { readonly kind: "menu"; readonly section: "planned" | "toPlan" };

export type Drop =
	| { readonly kind: "plan"; readonly task: TaskItem; readonly plan: Plan }
	| { readonly kind: "next"; readonly automation: AutomationItem; readonly next: number }
	| { readonly kind: "unplan"; readonly task: TaskItem }
	| { readonly kind: "refused"; readonly why: "past" }
	| { readonly kind: "nothing" };

const NOTHING: Drop = { kind: "nothing" };

/** The `grab` of what starts at `start` and was taken at `minutes` of `day`: in a later part of it, from its start on. */
export function grabOf(start: number, day: Date, minutes: number): number {
	return daysBetween(new Date(start), day) * 1440 + minutes - wallMinutes(start);
}

/** Where `dragged` would lie over `target`, for the preview; nowhere on the menu, nor for what can't be moved. */
export function landingOf({ item, grab }: Dragged, target: Target): Plan | undefined {
	if (target.kind === "menu") return undefined;
	const had = spanOf(item);
	if (had === undefined && item.kind === "automation") return undefined;
	return { start: startAt(target, grab, had?.start), minutes: had?.minutes ?? DEFAULT_MINUTES };
}

export function dropOf(dragged: Dragged, target: Target, now: number): Drop {
	const { item, from } = dragged;
	if (target.kind === "menu") {
		const off = from === "grid" || (from === "menu" && target.section === "toPlan");
		return item.kind === "task" && item.plan && off ? { kind: "unplan", task: item } : NOTHING;
	}
	const landing = landingOf(dragged, target);
	const had = spanOf(item);
	if (landing === undefined || (had && isSame(landing.start, had.start))) return NOTHING;
	if (item.kind === "task") return { kind: "plan", task: item, plan: landing };
	const next = landing.start;
	return next < now + SOONEST ? { kind: "refused", why: "past" } : { kind: "next", automation: item, next };
}

/**
 * Where the start lands: on the step of the grid nearest to it (the day before, if it was grabbed that far down), or on
 * a day of the month at the time it had.
 */
function startAt(target: Exclude<Target, { kind: "menu" }>, grab: number, had: number | undefined): number {
	if (target.kind === "time") return atMinutes(target.day, Math.min(snapped(target.minutes - grab), LAST));
	if (had === undefined) return atMinutes(target.day, MORNING);
	// Taken by the part it has on a later day, it starts as many days before.
	return onDay(addDays(target.day, -Math.floor(grab / 1440)), had);
}

/** The moment on `day` at which the clock reads what it does at `at`, to the millisecond. */
function onDay(day: Date, at: number): number {
	const time = new Date(at);
	return new Date(
		day.getFullYear(),
		day.getMonth(),
		day.getDate(),
		time.getHours(),
		time.getMinutes(),
		time.getSeconds(),
		time.getMilliseconds(),
	).getTime();
}

/** Whether a drop leaves it where it was. In the hour the clock repeats, both readings are the same place. */
function isSame(start: number, had: number): boolean {
	return start === had || start === onDay(new Date(had), had);
}
