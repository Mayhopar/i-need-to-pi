// Days as the calendar counts them, with nothing of Pi in them: a day is a local `Date` at 00:00, a moment is epoch
// milliseconds, and the minutes of a day are what the clock on the wall reads, 0 to 1440. All of it goes by the
// calendar's fields and never by adding 24 hours, so a day of 23 or 25 hours is a day like any other.

/** The day `date` is on. */
export function startOfDay(date: Date): Date {
	return addDays(date, 0);
}

/** The day `count` days after `date`'s (before it, when negative). */
export function addDays(date: Date, count: number): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
}

/** How many days `to`'s is after `from`'s. Counted in UTC, where each has 24 hours. */
export function daysBetween(from: Date, to: Date): number {
	const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
	return (day(to) - day(from)) / 86_400_000;
}

/** The same day of the month `count` months on, or that month's last day where it is shorter. */
export function addMonths(date: Date, count: number): Date {
	const last = new Date(date.getFullYear(), date.getMonth() + count + 1, 0);
	return new Date(last.getFullYear(), last.getMonth(), Math.min(date.getDate(), last.getDate()));
}

export function sameDay(a: Date, b: Date): boolean {
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function sameMonth(a: Date, b: Date): boolean {
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function isWeekend(date: Date): boolean {
	return date.getDay() === 0 || date.getDay() === 6;
}

/** The week's number as ISO 8601 has it, 1 to 53: from Monday, and week 1 holds the year's first Thursday. */
export function isoWeek(date: Date): number {
	const thursday = addDays(mondayOf(date), 3);
	return Math.floor(daysBetween(new Date(thursday.getFullYear(), 0, 1), thursday) / 7) + 1;
}

/** The seven days of `date`'s week, from Monday. */
export function weekOf(date: Date): readonly Date[] {
	return daysFrom(mondayOf(date), 7);
}

/** The six weeks a month is drawn as: 42 days, from the Monday on or before its first. */
export function monthGrid(date: Date): readonly Date[] {
	return daysFrom(mondayOf(new Date(date.getFullYear(), date.getMonth(), 1)), 42);
}

/** `count` days in a row, the first one `date`'s. */
export function daysFrom(date: Date, count: number): readonly Date[] {
	return Array.from({ length: count }, (_, index) => addDays(date, index));
}

/** A day's name in attributes and maps: "2027-03-28", by the local calendar. */
export function dayKey(date: Date): string {
	const two = (value: number) => String(value).padStart(2, "0");
	return `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The day `dayKey` names `key`. */
export function dayOf(key: string): Date {
	const [year = 0, month = 1, date = 1] = key.split("-").map(Number);
	return new Date(year, month - 1, date);
}

/**
 * The moment the clock reads `minutes` on `day`; 1440 is the next day's 00:00, and minutes below 0 are the day
 * before's. In an hour the clock skips it is as much later (02:30 reads 03:30), in one it repeats the first of the two.
 */
export function atMinutes(day: Date, minutes: number): number {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes).getTime();
}

/** The first moments of `day` and of the next one. */
export function endsOf(day: Date): readonly [start: number, end: number] {
	return [atMinutes(day, 0), atMinutes(day, 1440)];
}

/** What the clock reads at `at`, in whole minutes since 00:00. */
export function wallMinutes(at: number): number {
	const date = new Date(at);
	return date.getHours() * 60 + date.getMinutes();
}

function mondayOf(date: Date): Date {
	return addDays(date, -((date.getDay() + 6) % 7));
}
