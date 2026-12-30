// An automation's state in the few words a row has room for, with nothing of Pi in it: when it runs next, and how it
// repeats. `statusOf` is the one of the Automations app this calendar takes the place of.

/** What an automation publishes of itself, as far as the words need it. */
export type Summary = {
	readonly phase: "waiting" | "paused" | "done" | null;
	readonly nextAt?: number | undefined;
	readonly once: boolean;
	readonly failed: boolean;
};

/** `summary` (`null`: not published yet) as of `now`: "in 6h", "once, in 2h", "paused", "done", "failed, next in 2h". */
export function statusOf(summary: Summary | null, now: number): string {
	if (summary === null || summary.phase === null) return "";
	if (summary.phase === "paused") return "paused";
	if (summary.phase === "done") return summary.failed ? "failed" : "done";
	const next = untilOf((summary.nextAt ?? now) - now);
	if (summary.failed) return `failed, next ${next}`;
	return summary.once ? `once, ${next}` : next;
}

function untilOf(ms: number): string {
	if (ms <= 0) return "due now";
	const minutes = Math.ceil(ms / 60_000);
	if (minutes < 60) return `in ${minutes}m`;
	const hours = Math.round(minutes / 60);
	return hours < 48 ? `in ${hours}h` : `in ${Math.round(hours / 24)}d`;
}

const UNITS = [
	["week", 10_080],
	["day", 1440],
	["hour", 60],
	["minute", 1],
] as const;

/** How an automation repeats, in the largest unit that fits evenly: "Once", "Every 15 minutes", "Every 2 days". */
export function everyWords(minutes: number): string {
	for (const [unit, length] of UNITS) {
		const count = minutes / length;
		if (count >= 1 && Number.isInteger(count)) return count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`;
	}
	return "Once";
}
