import assert from "node:assert/strict";
import { it } from "node:test";
import { everyWords, statusOf } from "../status.ts";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

const waiting = (minutes: number, over: { once?: boolean; failed?: boolean } = {}) =>
	statusOf({ phase: "waiting", nextAt: NOW + minutes * MINUTE, once: false, failed: false, ...over }, NOW);

it("says how long until the next run", () => {
	assert.deepEqual(
		[-5, 0, 0.1, 59, 60, 89, 90, 47 * 60, 48 * 60, 24 * 60 * 9].map((minutes) => waiting(minutes)),
		["due now", "due now", "in 1m", "in 59m", "in 1h", "in 1h", "in 2h", "in 47h", "in 2d", "in 9d"],
	);
	assert.equal(statusOf({ phase: "waiting", once: false, failed: false }, NOW), "due now");
});

it("says when it runs once, and when it failed", () => {
	assert.equal(waiting(120, { once: true }), "once, in 2h");
	assert.equal(waiting(120, { failed: true }), "failed, next in 2h");
	assert.equal(waiting(120, { once: true, failed: true }), "failed, next in 2h");
});

it("says paused, done and failed, and nothing before the first summary", () => {
	assert.equal(statusOf({ phase: "paused", once: false, failed: true }, NOW), "paused");
	assert.equal(statusOf({ phase: "done", once: true, failed: false }, NOW), "done");
	assert.equal(statusOf({ phase: "done", once: true, failed: true }, NOW), "failed");
	assert.equal(statusOf({ phase: null, once: false, failed: false }, NOW), "");
	assert.equal(statusOf(null, NOW), "");
});

it("says how it repeats, in the largest unit that fits", () => {
	assert.deepEqual([0, 1, 15, 60, 90, 180, 1440, 1500, 2880, 10_080, 20_160].map(everyWords), [
		"Once",
		"Every minute",
		"Every 15 minutes",
		"Every hour",
		"Every 90 minutes",
		"Every 3 hours",
		"Every day",
		"Every 25 hours",
		"Every 2 days",
		"Every week",
		"Every 2 weeks",
	]);
});
