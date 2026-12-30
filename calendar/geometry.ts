// Where things stand on the hour grid, with nothing of Pi in it: pixels to minutes and back, the parts a plan is
// drawn as on the days shown, and what dragging an edge makes of it. Places are wall clock minutes, lengths are
// elapsed ones; they differ on the two days a year the clock changes.

import { atMinutes, wallMinutes } from "./dates.ts";

/** An hour's height in pixels. */
export const HOUR = 48;
/** The minutes things snap to; also the shortest plan. */
export const STEP = 15;
/** How long a task is planned for, until someone says otherwise. */
export const DEFAULT_MINUTES = 30;

const DAY = 1440;
const MINUTE = 60_000;

/** When something is planned: its start (epoch ms) and how long it takes (whole minutes). */
export type Plan = { readonly start: number; readonly minutes: number };

/** A plan's part on one day, in wall clock minutes; `first` and `last`: the plan starts, ends in it. */
export type Segment = {
	readonly day: Date;
	readonly from: number;
	readonly to: number;
	readonly first: boolean;
	readonly last: boolean;
};

/** How far down the grid `minutes` is, in pixels. */
export function yOf(minutes: number): number {
	return (minutes / 60) * HOUR;
}

/** The step nearest to `y` pixels down the grid, never off the day. */
export function minutesAt(y: number): number {
	return clamp(Math.round(((y / HOUR) * 60) / STEP) * STEP, 0, DAY - STEP);
}

/** The parts of a plan on `days`, in their order; a day it does not touch has none. */
export function segmentsOf({ start, minutes }: Plan, days: readonly Date[]): readonly Segment[] {
	const end = start + minutes * MINUTE;
	return days.flatMap((day) => {
		const dayStart = atMinutes(day, 0);
		const dayEnd = atMinutes(day, DAY);
		if (end <= dayStart || start >= dayEnd) return [];
		const first = start >= dayStart;
		const last = end <= dayEnd;
		const from = first ? wallMinutes(start) : 0;
		const to = end < dayEnd ? wallMinutes(end) : DAY;
		// The clock went back meanwhile: the end reads no later than the start, and still wants a block to press.
		return [{ day, from, to: to > from ? to : Math.min(from + STEP, DAY), first, last }];
	});
}

/** `plan` with one edge dragged to the moment `at`; the other edge stays. */
export function resized(plan: Plan, edge: "start" | "end", at: number): Plan {
	const end = plan.start + plan.minutes * MINUTE;
	const elapsed = edge === "end" ? at - plan.start : end - at;
	const minutes = clamp(Math.round(elapsed / MINUTE), STEP, DAY);
	return { start: edge === "end" ? plan.start : end - minutes * MINUTE, minutes };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}
