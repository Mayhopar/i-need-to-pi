import assert from "node:assert/strict";
import { it } from "node:test";
import { claudeLimits, codexLimits, goesHome, readUsage } from "../usage.ts";
import { ago, left, ringOf, tone, usedNow } from "../words.ts";

it("reads Claude's limits", () => {
	const read = claudeLimits(
		{
			five_hour: { utilization: 41.6, resets_at: "2026-12-23T22:00:00Z" },
			seven_day: { utilization: 72, resets_at: null },
			limits: [{ kind: "weekly_scoped", percent: 9, scope: { model: { display_name: "Opus" } } }, { kind: "other" }],
		},
		{ account: { email: "a@b.c", has_claude_max: true } },
	);
	assert.deepEqual(read, {
		email: "a@b.c",
		plan: "Max",
		limits: [
			{ label: "Session (5h)", used: 42, resetsAt: Date.parse("2026-12-23T22:00:00Z") },
			{ label: "Weekly", used: 72, resetsAt: null },
			{ label: "Weekly · Opus", used: 9, resetsAt: null },
		],
	});
});

it("reads Codex's limits", () => {
	const read = codexLimits(
		{
			email: "a@b.c",
			plan_type: "prolite",
			rate_limit: {
				primary_window: { used_percent: 94, limit_window_seconds: 604800, reset_at: 2000 },
				secondary_window: null,
			},
		},
		0,
	);
	assert.deepEqual(read.limits, [{ label: "Weekly", used: 94, resetsAt: 2_000_000 }]);
	assert.equal(read.plan, "prolite");
});

it("takes an unknown answer as no limits", () => {
	assert.deepEqual(claudeLimits({ five_hour: null, limits: "x" }, {}).limits, []);
	assert.deepEqual(codexLimits({ rate_limit: [] }).limits, []);
});

it("sends a key only to its own provider", () => {
	assert.equal(goesHome("anthropic", undefined), true);
	assert.equal(goesHome("openai-codex", "https://chatgpt.com/backend-api"), true);
	assert.equal(goesHome("anthropic", "https://proxy.example"), false);
});

it("says a refusal without the key", async (t) => {
	t.mock.method(globalThis, "fetch", async () => new Response("no", { status: 429 }));
	await assert.rejects(readUsage("anthropic", "secret-token"), (error: Error) => {
		assert.match(error.message, /429/);
		return !error.message.includes("secret-token");
	});
});

it("words times and tones", () => {
	const hour = 3_600_000;
	assert.equal(left(89 * hour, 0), "3d 17h");
	assert.equal(left(hour + 60_000, 0), "1h 1m");
	assert.equal(left(0, 1), null);
	assert.equal(usedNow({ label: "x", used: 94, resetsAt: 5 }, 6), 0);
	assert.deepEqual([69, 70, 90].map(tone), ["normal", "warning", "danger"]);
	assert.equal(ago(0, 5 * 60_000), "Updated 5m ago");
});

it("leaves a single model's limit out of the ring", () => {
	const limit = (label: string, used: number) => ({ label, used, resetsAt: null });
	assert.equal(ringOf([limit("Weekly", 72), limit("Weekly · Fable", 100)], 0), 72);
	assert.equal(ringOf([limit("Weekly · Fable", 100)], 0), 100);
	assert.equal(ringOf([], 0), 0);
});
