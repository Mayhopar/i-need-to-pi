// What dropping an item does, with nothing of Pi in it: the preview and the drop both ask here, and the page only
// carries out the answer.

import { atMinutes } from "./dates.ts";
import { DEFAULT_MINUTES, type Plan, STEP } from "./geometry.ts";
import type { AutomationItem, Item, TaskItem } from "./items.ts";

/** An automation takes a next run no sooner than this. One that repeats would run at once, so it is refused here. */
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

export function dropOf(dragged: Dragged, target: Target, now: number): Drop {
	const { item, from, grab } = dragged;
	if (item.kind === "automation") {
		// Only a next run moves; onto the menu there is nothing to take off.
		if (target.kind === "menu" || item.phase !== "waiting" || item.nextAt === undefined) return NOTHING;
		const next = startAt(target, grab, item.nextAt);
		if (isSame(next, item.nextAt)) return NOTHING;
		return next < now + SOONEST ? { kind: "refused", why: "past" } : { kind: "next", automation: item, next };
	}
	if (target.kind === "menu") {
		const off = from === "grid" || (from === "menu" && target.section === "toPlan");
		return item.plan && off ? { kind: "unplan", task: item } : NOTHING;
	}
	const start = startAt(target, grab, item.plan?.start);
	if (item.plan && isSame(start, item.plan.start)) return NOTHING;
	return { kind: "plan", task: item, plan: { start, minutes: item.plan?.minutes ?? DEFAULT_MINUTES } };
}

/**
 * Where the start lands: on the step of the grid nearest to it (the day before, if it was grabbed that far down), or on
 * a day of the month at the time it had.
 */
function startAt(target: Exclude<Target, { kind: "menu" }>, grab: number, had: number | undefined): number {
	if (target.kind === "time")
		return atMinutes(target.day, Math.min(Math.round((target.minutes - grab) / STEP) * STEP, LAST));
	return had === undefined ? atMinutes(target.day, MORNING) : onDay(target.day, had);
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
