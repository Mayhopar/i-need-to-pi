// The calendar's views, with nothing of Pi in them: which days each shows, where the arrows and the keys lead, what
// the title says, and which view a pane of a width starts with. After `calendarNavigation.ts` of the owner's Calendar
// app.

import { addDays, addMonths, daysFrom, isWeekend, monthGrid, startOfDay, weekOf } from "./dates.ts";

/** `3day` is the shown day between its neighbours, `days` a number of days from the shown one. */
export type View = "day" | "3day" | "week" | "days" | "month";

/** How many days `days` may show. */
export const DAY_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9] as const;
/** How many it shows until the person chooses. */
export const DAY_COUNT = 4;

/** The days `view` shows when `date` is the shown one; `count` is for `days` alone. */
export function daysOf(view: View, date: Date, count: number = DAY_COUNT): readonly Date[] {
	switch (view) {
		case "day":
			return [startOfDay(date)];
		case "3day":
			return daysFrom(addDays(date, -1), 3);
		case "week":
			return weekOf(date);
		case "days":
			return daysFrom(date, count);
		case "month":
			return monthGrid(date);
	}
}

/** `days` as `view` shows them with weekends off: only a week and a month lose theirs, the others name their days. */
export function withoutWeekends(view: View, days: readonly Date[]): readonly Date[] {
	return view === "week" || view === "month" ? days.filter((day) => !isWeekend(day)) : days;
}

/** The shown day after an arrow: `by` days on, but one step in a month is a month. */
export function step(view: View, date: Date, by: 1 | -1 | 7 | -7): Date {
	return view === "month" && (by === 1 || by === -1) ? addMonths(date, by) : addDays(date, by);
}

/** The header's title: "Wed, Dec 30" for a day; else "December 2026", as the days' heads say the rest. */
export function titleOf(view: View, date: Date, locale?: string): string {
	return date.toLocaleDateString(
		locale,
		view === "day" ? { weekday: "short", month: "short", day: "numeric" } : { month: "long", year: "numeric" },
	);
}

/** What a key press shows: 1 or D a day, 0 or W a week, M a month, 2 to 9 that many days. */
export function viewOfKey(
	key: string,
):
	| { readonly view: "day" | "week" | "month" }
	| { readonly view: "days"; readonly count: (typeof DAY_COUNTS)[number] }
	| undefined {
	switch (key.toLowerCase()) {
		case "1":
		case "d":
			return { view: "day" };
		case "0":
		case "w":
			return { view: "week" };
		case "m":
			return { view: "month" };
	}
	const count = DAY_COUNTS.find((count) => String(count) === key);
	return count && { view: "days", count };
}

/** The view for a pane `width` pixels wide, until the person chooses one. */
export function defaultView(width: number): View {
	if (width < 420) return "day";
	return width < 900 ? "3day" : "week";
}
