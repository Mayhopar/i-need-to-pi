import assert from "node:assert/strict";
import { it } from "node:test";
import { countsOf, dueOnFocus, FOCUS_REST_MS, gitOf, partsOf } from "../parts.ts";

const none = { running: 0, failed: 0, done: 0 };

it("says nothing with nothing to say", () => assert.deepEqual(partsOf(none, null), []));

it("counts working subagents and failures", () =>
	assert.deepEqual(partsOf({ running: 3, failed: 1, done: 2 }, null), [
		{ key: "subagents", text: "3 subagents working", tone: "normal" },
		{ key: "failed", text: "1 failed", tone: "negative" },
	]));

it("counts every subagent at rest, muted", () =>
	assert.deepEqual(partsOf({ running: 0, failed: 0, done: 1 }, null), [
		{ key: "subagents", text: "1 subagent", tone: "muted" },
	]));

it("says one working in the singular", () =>
	assert.equal(partsOf({ running: 1, failed: 0, done: 0 }, null)[0]?.text, "1 subagent working"));

it("shows git parts only above zero", () => {
	const git = { uncommitted: 12, uncommittedCut: false, ahead: 0, aheadCut: false, base: "main" };
	assert.deepEqual(partsOf(none, git), [{ key: "uncommitted", text: "12 uncommitted", tone: "normal" }]);
});

it("names the base and marks cut counts", () => {
	const git = { uncommitted: 3000, uncommittedCut: true, ahead: 200, aheadCut: true, base: "main" };
	assert.deepEqual(
		partsOf(none, git).map((part) => part.text),
		["3000+ uncommitted", "200+ ahead of main"],
	);
});

it("shows no ahead part without a base", () =>
	assert.deepEqual(
		partsOf(none, { uncommitted: 0, uncommittedCut: false, ahead: 4, aheadCut: false, base: null }),
		[],
	));

it("reads a stack", () =>
	assert.deepEqual(
		gitOf(
			{
				base: { name: "main", revision: "a" },
				cut: false,
				revisions: [{ kind: "working" }, { kind: "commit" }, { kind: "commit" }],
			},
			{ files: [{}, {}], folders: [{ path: "out", files: 150 }], cut: false },
		),
		{ uncommitted: 152, uncommittedCut: false, ahead: 2, aheadCut: false, base: "main" },
	));

it("reads a clean stack with no files asked", () =>
	assert.equal(gitOf({ base: null, cut: false, revisions: [] }, null)?.uncommitted, 0));

it("reads no repository", () => assert.equal(gitOf(null, null), null));

it("groups runs as Pi does", () =>
	assert.deepEqual(
		countsOf(
			[
				{ run: { kind: "busy" }, lastActivityAt: 5 },
				{ run: { kind: "idle" }, lastActivityAt: -1 },
				{ run: { kind: "idle" }, lastActivityAt: 5 },
				{ run: { kind: "stopped" }, lastActivityAt: 5 },
				{ run: { kind: "failed" }, lastActivityAt: 5 },
			],
			-1,
		),
		{ running: 2, failed: 1, done: 2 },
	));

it("reads again on focus only after a rest", () => {
	assert.equal(dueOnFocus(null, 1000), true);
	assert.equal(dueOnFocus(1000, 1000 + FOCUS_REST_MS - 1), false);
	assert.equal(dueOnFocus(1000, 1000 + FOCUS_REST_MS), true);
});
