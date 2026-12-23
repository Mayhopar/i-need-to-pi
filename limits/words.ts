// What the numbers say.

import type { Limit } from "./own.ts";

const MINUTE = 60_000;

/** What of `limit` is used at `now`: nothing once it started again after it was read. */
export const usedNow = (limit: Limit, now: number) =>
	limit.resetsAt !== null && limit.resetsAt <= now ? 0 : limit.used;

/** What an account's ring shows: its tightest limit, those of a single model ("Weekly · Opus") aside when it has others. */
export function ringOf(limits: readonly Limit[], now: number): number {
	const wide = limits.filter(({ label }) => !label.includes(" · "));
	return Math.max(0, ...(wide.length > 0 ? wide : limits).map((limit) => usedNow(limit, now)));
}

export const tone = (used: number) => (used >= 90 ? "danger" : used >= 70 ? "warning" : "normal");

/** The time until `at`: "3d 17h", "2h 5m", "14m"; none once it is past. */
export function left(at: number | null, now: number): string | null {
	if (at === null || at <= now) return null;
	const minutes = Math.ceil((at - now) / MINUTE);
	const [days, hours, rest] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60];
	if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	if (hours > 0) return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
	return `${rest}m`;
}

/** How old the numbers are. */
export function ago(at: number, now: number): string {
	const minutes = Math.floor((now - at) / MINUTE);
	if (minutes < 1) return "Updated just now";
	if (minutes < 60) return `Updated ${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	return hours < 24 ? `Updated ${hours}h ago` : `Updated ${Math.floor(hours / 24)}d ago`;
}
