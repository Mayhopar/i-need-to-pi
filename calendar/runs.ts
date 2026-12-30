// When an automation runs on a day, with nothing of Pi in it. Runs are counted, never walked through: a day far
// ahead of one that repeats each minute costs what today does.

import { atMinutes } from "./dates.ts";

/** The most runs a day shows one by one. */
const TIMED_MAX = 4;

/** The next run (epoch ms) and the minutes between runs: 0 for one that runs once, absent while not known. */
export type Repeat = { readonly nextAt?: number | undefined; readonly every?: number | undefined };

/** A run at `at`; `next`: the one it waits for, the others follow from it. */
export type Run = { readonly at: number; readonly next: boolean };

/** The runs on `day`: those shown at their time, and how many `more` there are. */
export function runsOn(
	day: Date,
	{ nextAt, every = 0 }: Repeat,
): { readonly timed: readonly Run[]; readonly more: number } {
	if (nextAt === undefined) return { timed: [], more: 0 };
	const start = atMinutes(day, 0);
	const end = atMinutes(day, 1440);
	if (!(every > 0)) return { timed: nextAt >= start && nextAt < end ? [{ at: nextAt, next: true }] : [], more: 0 };
	const period = every * 60_000;
	/** The first run at or after `at`, counted from the next one, which is 0. */
	const from = (at: number) => Math.max(0, Math.ceil((at - nextAt) / period));
	const first = from(start);
	const count = from(end) - first;
	const shown = count <= TIMED_MAX ? count : first === 0 ? 1 : 0;
	const timed = Array.from({ length: shown }, (_, index) => ({
		at: nextAt + (first + index) * period,
		next: first + index === 0,
	}));
	return { timed, more: count - shown };
}
