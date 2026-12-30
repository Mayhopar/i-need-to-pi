// The calendar's views, with nothing of Pi in them: which days each shows, where the arrows lead, and which one a
// pane of a width starts with.

import { addDays, addMonths, daysFrom, monthGrid, startOfDay, weekOf } from "./dates.ts";

/** `days` is three days, from the one shown. */
export type View = "day" | "days" | "week" | "month";

/** The days `view` shows when `date` is the shown one. */
export function daysOf(view: View, date: Date): readonly Date[] {
	switch (view) {
		case "day":
			return [startOfDay(date)];
		case "days":
			return daysFrom(date, 3);
		case "week":
			return weekOf(date);
		case "month":
			return monthGrid(date);
	}
}

/** The shown day after a press on next (1) or previous (-1). */
export function step(view: View, date: Date, direction: 1 | -1): Date {
	switch (view) {
		case "day":
			return addDays(date, direction);
		case "days":
			return addDays(date, 3 * direction);
		case "week":
			return addDays(date, 7 * direction);
		case "month":
			return addMonths(date, direction);
	}
}

/** The view for a pane `width` pixels wide, until the person chooses one. */
export function defaultView(width: number): View {
	if (width < 420) return "day";
	return width < 900 ? "days" : "week";
}
