// When a design was changed, in a few words.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Time `then` as it is said at `now`: the minutes and hours of the last day, then the date. */
export function whenOf(then: number, now: number): string {
	const past = now - then;
	if (past < MINUTE) return "Just now";
	if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`;
	if (past < 24 * HOUR) return `${Math.floor(past / HOUR)} h ago`;
	const date = new Date(then);
	return date.toLocaleDateString("en", {
		day: "numeric",
		month: "short",
		...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
	});
}
