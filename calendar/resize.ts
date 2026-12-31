// What dragging an edge of a planned task makes of its plan, with nothing of Pi in it. After `useCalendarResize.ts` of
// the owner's Calendar app: the edge snaps to the grid's steps, on the day it was taken on.

import { atMinutes } from "./dates.ts";
import { type Plan, resized, STEP } from "./geometry.ts";

/** An edge as it was taken: the day it is on, and how many minutes under it the pointer is. */
export type Taken = { readonly edge: "start" | "end"; readonly day: Date; readonly grab: number };

/** `plan` with the edge `taken` while the pointer is at `minutes` of its day (`minutesUnder`). */
export function resizedTo(plan: Plan, { edge, day, grab }: Taken, minutes: number): Plan {
	const at = Math.min(1440, Math.max(0, Math.round((minutes - grab) / STEP) * STEP));
	return resized(plan, edge, atMinutes(day, at));
}
