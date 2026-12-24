import assert from "node:assert/strict";
import { it } from "node:test";
import { type Fact, factsOf, fold, type Kept, STEPS_MAX, summaryOf, type Turn } from "../turns.ts";

const input = (entry: number, text: string, kind: "person" | "subagent" = "person", name = "Oleg"): Fact => ({
	kind: "input",
	entry,
	at: entry * 1000,
	author: kind,
	name,
	text,
});
const calls = (entry: number, ids: readonly string[], text = "", stop = "toolUse"): Fact => ({
	kind: "calls",
	entry,
	at: entry * 1000,
	calls: ids.map((id) => ({ id, tool: "bash", args: { command: `run ${id}` } })),
	text,
	stop,
	error: null,
});
const result = (entry: number, call: string, failed = false): Fact => ({
	kind: "result",
	entry,
	at: entry * 1000,
	call,
	failed,
	text: `out ${call}`,
	nested: 0,
	durationMs: 400,
});

const kept = (max = 8): Kept => ({ turns: [], through: 0, max });
const run = (state: Kept, facts: readonly Fact[]): Set<number> => {
	const changed = new Set<number>();
	for (const fact of facts) for (const turn of fold(state, fact.entry, [fact])) changed.add(turn);
	return changed;
};

it("starts a turn at a person's input and hangs the work under it", () => {
	const state = kept();
	run(state, [input(1, "fix the login"), calls(2, ["a", "b"]), result(3, "a"), result(4, "b", true)]);
	const [turn] = state.turns as [Turn];
	assert.equal(state.turns.length, 1);
	assert.equal(turn.turn, 1);
	assert.equal(turn.prompt, "fix the login");
	assert.equal(turn.outcome, null);
	assert.deepEqual(
		turn.steps.map((step) => [step.id, step.tool, step.summary, step.endedAt, step.failed]),
		[
			["a", "bash", "run a", 3000, false],
			["b", "bash", "run b", 4000, true],
		],
	);
	// A result says how long its call took: the call started that long before it.
	assert.equal(turn.steps[0]?.startedAt, 2600);
	assert.equal(turn.steps[0]?.output, "out a");
	assert.equal(state.through, 4);
});

it("ends a turn at an answer without calls, by how the model stopped", () => {
	for (const [stop, outcome] of [
		["stop", "answered"],
		["aborted", "stopped"],
		["error", "failed"],
	] as const) {
		const state = kept();
		run(state, [input(1, "hi"), calls(2, [], "Hello.", stop)]);
		assert.equal(state.turns[0]?.outcome, outcome);
		assert.equal(state.turns[0]?.reply, "Hello.");
	}
});

it("lets a stop or a failure end a turn that was asking for tools", () => {
	const stopped = kept();
	run(stopped, [input(1, "go"), calls(2, ["a"], "", "aborted")]);
	assert.equal(stopped.turns[0]?.outcome, "stopped");
	const failed = kept();
	run(failed, [input(1, "go"), calls(2, ["a"], "", "error")]);
	assert.equal(failed.turns[0]?.outcome, "failed");
});

it("keeps little of big arguments and long output", () => {
	const state = kept();
	const big = "x".repeat(100_000);
	run(state, [
		input(1, "go"),
		{
			kind: "calls",
			entry: 2,
			at: 2000,
			calls: [{ id: "a", tool: "write", args: { path: "a.txt", content: big, more: [big, { deep: big }] } }],
			text: "",
			stop: "toolUse",
			error: null,
		},
	]);
	const input0 = state.turns[0]?.steps[0]?.input ?? "";
	assert.ok(input0.length <= 300);
	assert.match(input0, /"path": "a.txt"/);
	const [fact] = factsOf(
		{
			id: 3,
			kind: "pi.tool-result",
			model: [
				{
					role: "toolResult",
					timestamp: 1,
					toolCallId: "a",
					content: [
						{ type: "text", text: "a".repeat(200) },
						{ type: "text", text: big },
						{ type: "text", text: big },
					],
				},
			],
		},
		() => undefined,
	);
	assert.ok(fact?.kind === "result" && fact.text.length <= 302 && fact.text.startsWith("aaa"));
});

it("keeps a subagent's report in the turn it arrives in, and opens that turn again", () => {
	const state = kept();
	run(state, [input(1, "review it"), calls(2, [], "Waiting."), input(3, "done", "subagent", "reviewer")]);
	assert.equal(state.turns.length, 1);
	assert.equal(state.turns[0]?.outcome, null);
	run(state, [calls(4, ["a"])]);
	assert.equal(state.turns[0]?.steps.length, 1);
});

it("names work whose prompt was not read", () => {
	const state = kept();
	run(state, [calls(7, ["a"])]);
	assert.equal(state.turns[0]?.prompt, null);
	assert.equal(state.turns[0]?.turn, 7);
	const reported = kept();
	run(reported, [input(9, "all green", "subagent", "tester")]);
	assert.equal(reported.turns[0]?.from, "tester");
});

it("keeps the newest turns and says which changed", () => {
	const state = kept(2);
	const changed = run(state, [input(1, "one"), input(2, "two"), input(3, "three"), calls(4, ["a"])]);
	assert.deepEqual(
		state.turns.map((turn) => turn.turn),
		[2, 3],
	);
	assert.deepEqual([...changed].sort(), [1, 2, 3]);
	assert.deepEqual([...run(state, [result(5, "a")])], [3]);
});

it("skips what it already folded", () => {
	const state = kept();
	run(state, [input(1, "one"), calls(2, ["a"])]);
	assert.equal(run(state, [calls(2, ["a"])]).size, 0);
	assert.equal(state.turns[0]?.steps.length, 1);
});

it("counts the calls it drops from a long turn", () => {
	const state = kept();
	run(state, [input(1, "go")]);
	for (let at = 0; at < STEPS_MAX + 3; at++) run(state, [calls(2 + at, [`c${at}`])]);
	assert.equal(state.turns[0]?.steps.length, STEPS_MAX);
	assert.equal(state.turns[0]?.dropped, 3);
	assert.equal(state.turns[0]?.steps[0]?.id, "c3");
});

it("says a call's arguments in one line", () => {
	assert.equal(summaryOf({ command: "npm test\n  --watch" }), "npm test --watch");
	assert.equal(summaryOf({ limit: 3, path: "src/app.ts" }), "src/app.ts");
	assert.equal(summaryOf({ count: 3 }), null);
	assert.equal(summaryOf("x".repeat(200))?.length, 80);
});

it("reads Pi's entries as facts", () => {
	const said = () => ({ author: "person" as const, name: "Oleg", text: "do it" });
	assert.deepEqual(factsOf({ id: 1, kind: "pi.harness.input", model: [] }, said), [
		{ kind: "input", entry: 1, at: 0, author: "person", name: "Oleg", text: "do it" },
	]);
	const none = () => undefined;
	assert.deepEqual(
		factsOf(
			{
				id: 2,
				kind: "pi.assistant",
				model: [
					{
						role: "assistant",
						timestamp: 5000,
						durationMs: 1500,
						stopReason: "toolUse",
						content: [
							{ type: "thinking", thinking: "hm" },
							{ type: "text", text: "Reading." },
							{ type: "toolCall", id: "a", name: "read", arguments: { path: "x" } },
						],
					},
				],
			},
			none,
		),
		[
			{
				kind: "calls",
				entry: 2,
				at: 6500,
				calls: [{ id: "a", tool: "read", args: { path: "x" } }],
				text: "Reading.",
				stop: "toolUse",
				error: null,
			},
		],
	);
	assert.deepEqual(
		factsOf(
			{
				id: 3,
				kind: "pi.tool-result",
				model: [
					{
						role: "toolResult",
						timestamp: 7000,
						durationMs: 20,
						toolCallId: "a",
						isError: true,
						content: [{ type: "text", text: "no such file" }],
						nestedCalls: { calls: [{}, {}] },
					},
				],
			},
			none,
		),
		[
			{
				kind: "result",
				entry: 3,
				at: 7000,
				call: "a",
				failed: true,
				text: "no such file",
				nested: 2,
				durationMs: 20,
			},
		],
	);
	// A user message that is no input of the harness's: a hook's continuation.
	assert.deepEqual(
		factsOf({ id: 4, kind: "pi.user", model: [{ role: "user", timestamp: 9, content: "go on" }] }, none),
		[{ kind: "continue", entry: 4, at: 9 }],
	);
	assert.deepEqual(
		factsOf({ id: 5, kind: "pi.system", model: [{ role: "system", timestamp: 9, content: "" }] }, none),
		[],
	);
});
