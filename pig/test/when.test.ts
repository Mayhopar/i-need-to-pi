import assert from "node:assert/strict";
import { it } from "node:test";
import { whenOf } from "../when.ts";

it("says when in a few words", () => {
	const now = new Date(2026, 5, 15, 12, 0).getTime();
	const ago = (minutes: number) => whenOf(now - minutes * 60_000, now);
	assert.deepEqual(
		[ago(0), ago(1), ago(59), ago(60), ago(23 * 60 + 59), ago(24 * 60), ago(400 * 24 * 60)],
		["Just now", "1 min ago", "59 min ago", "1 h ago", "23 h ago", "Jun 14", "May 11, 2025"],
	);
	// A machine whose clock is ahead.
	assert.equal(ago(-5), "Just now");
});
