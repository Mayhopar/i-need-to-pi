import assert from "node:assert/strict";
import { it } from "node:test";
import { boundToPi, branchesOf, branchNames, newestRuns, runOf, worktreesOf } from "../read.ts";

const state = (over: object = {}) =>
	JSON.stringify({
		run_id: "resume-0ac3",
		status: "running",
		created_at: 1000,
		integration_branch: "pipeline/resume-0ac3",
		settings: { limits: { lease_ttl_ticks: 2, tick_seconds: 60, permission_stall_minutes: 10 } },
		tasks: [
			{ id: "share-button", status: "accepted", attempt: 1, thread_id: null, commit: "c".repeat(40) },
			{
				id: "share-sheet",
				status: "building",
				attempt: 2,
				thread_id: "pipeline-build-d0f6bdf7",
				attempt_started_at: 1100.5,
				last_activity: 1200,
				watchdog: { nudged: true },
				commit: null,
			},
			{ id: "share-link", status: "pending", attempt: 0, dependencies: ["share-sheet"] },
		],
		...over,
	});

it("reads a running run: its settings, its branch and its tasks", () => {
	const run = runOf("resume-0ac3", state(), 5_000_000, true);
	assert.equal(run?.status, "running");
	assert.equal(run?.createdAt, 1_000_000);
	assert.equal(run?.changedAt, 5_000_000);
	assert.equal(run?.leaseSeconds, 120);
	assert.equal(run?.quietSeconds, 300);
	assert.equal(run?.branch, "pipeline/resume-0ac3");
	assert.deepEqual(
		run?.tasks.map((task) => [task.id, task.status, task.attempt, task.worker?.name ?? null]),
		[
			["share-button", "accepted", 1, null],
			["share-sheet", "building", 2, "pipeline-build-d0f6bdf7"],
			["share-link", "pending", 0, null],
		],
	);
	assert.deepEqual(run?.tasks[1]?.worker, {
		name: "pipeline-build-d0f6bdf7",
		startedAt: 1_100_500,
		lastActivityAt: 1_200_000,
		nudged: true,
	});
	assert.equal(run?.planner, null);
	assert.equal(run?.summary, null);
});

it("tells a builder that handed its work in: still building, with a commit and a review checkout", () => {
	const tasks = [
		{ id: "a", status: "building", thread_id: "pipeline-build-1", commit: "c".repeat(40), review_worktree: "/r/a" },
		{ id: "b", status: "building", thread_id: "pipeline-build-2", commit: "c".repeat(40) },
		{ id: "c", status: "reviewing", thread_id: "pipeline-review-3", commit: "c".repeat(40), review_worktree: "/r/c" },
	];
	const run = runOf("r", state({ tasks }), 1, true);
	assert.deepEqual(
		run?.tasks.map((task) => task.handedIn),
		[true, false, false],
	);
});

it("names no worker for one being started, and none at all for a task at rest", () => {
	const tasks = [
		{ id: "a", status: "building", thread_id: null, spawn_intent: { role: "build" } },
		{ id: "b", status: "reviewing", thread_id: null },
		{ id: "c", status: "blocked", thread_id: "pipeline-build-9", reason: "dependency_blocked" },
	];
	const run = runOf("r", state({ tasks }), 1, true);
	assert.deepEqual(
		run?.tasks.map((task) => task.worker),
		[
			{ name: null, startedAt: null, lastActivityAt: null, nudged: false },
			{ name: null, startedAt: null, lastActivityAt: null, nudged: false },
			null,
		],
	);
});

it("reads the planner of a clarifying run and the worker of a running summary", () => {
	const planning = runOf(
		"r",
		state({ status: "clarifying", clarify_thread_id: "pipeline-clarify-1", tasks: undefined }),
		1,
		false,
	);
	assert.deepEqual(planning?.planner, {
		name: "pipeline-clarify-1",
		startedAt: 1_000_000,
		lastActivityAt: null,
		nudged: false,
	});
	assert.deepEqual(planning?.tasks, []);
	assert.equal(planning?.planned, false);
	const summary = {
		status: "running",
		thread_id: "pipeline-summary-1",
		attempt_started_at: 2000,
		last_activity: 2100,
	};
	assert.equal(runOf("r", state({ status: "summarizing", summary }), 1, true)?.summary?.name, "pipeline-summary-1");
	// A summary that is over, or a run that is not summarizing, names none.
	assert.equal(
		runOf("r", state({ status: "completed", summary: { ...summary, status: "done" } }), 1, true)?.summary,
		null,
	);
	assert.equal(runOf("r", state({ status: "blocked", summary: { status: "failed" } }), 1, true)?.summary, null);
});

it("falls back to the pipeline's defaults where the settings say nothing", () => {
	const run = runOf("r", state({ settings: { limits: { tick_seconds: "60" } } }), 1, true);
	assert.equal(run?.leaseSeconds, 120);
	assert.equal(run?.quietSeconds, 300);
	assert.equal(runOf("r", state({ settings: null }), 1, true)?.leaseSeconds, 120);
});

it("takes odd input as absent facts, never as a throw", () => {
	assert.equal(runOf("r", "not json", 1, true), null);
	assert.equal(runOf("r", "[]", 1, true), null);
	assert.equal(runOf("r", JSON.stringify({ tasks: [] }), 1, true), null);
	const odd = {
		status: "running",
		created_at: "yesterday",
		integration_branch: 7,
		reason: { why: "x" },
		tasks: [
			"x",
			null,
			{ status: "building" },
			{ id: 4 },
			{ id: "ok", status: 9, attempt: -2, reason: "x".repeat(900) },
		],
	};
	const run = runOf("r", JSON.stringify(odd), 1, true);
	assert.equal(run?.createdAt, null);
	assert.equal(run?.branch, null);
	assert.equal(run?.reason, null);
	assert.deepEqual(
		run?.tasks.map((task) => [task.id, task.status, task.attempt, task.reason?.length]),
		[["ok", "unknown", 0, 300]],
	);
});

it("cuts a long task list and says so", () => {
	const tasks = Array.from({ length: 230 }, (_, at) => ({ id: `t${at}`, status: "pending" }));
	const run = runOf("r", state({ tasks }), 1, true);
	assert.equal(run?.tasks.length, 200);
	assert.equal(run?.tasksCut, true);
});

it("knows a checkout bound to Pi", () => {
	assert.equal(boundToPi('{ "project_id": "roam" }'), true);
	assert.equal(boundToPi('{ "project_id": "proj_pidq5u6gxj" }'), false);
	assert.equal(boundToPi("{"), false);
	assert.equal(boundToPi("[]"), false);
});

it("looks into the run folders changed last", () => {
	const entries = [
		{ name: "20261224-012048-c54e", mtimeMs: 10 },
		{ name: "resume-0ac3", mtimeMs: 40 },
		{ name: "resume-f777", mtimeMs: 30 },
		{ name: "resume-330b", mtimeMs: 20 },
	];
	assert.deepEqual(newestRuns(entries), ["resume-0ac3", "resume-f777", "resume-330b"]);
	assert.deepEqual(newestRuns([]), []);
});

const PORCELAIN = `worktree /Users/me/shop
HEAD b67b541b67b541b67b541b67b541b67b541b67b5
branch refs/heads/feat/share

worktree /Users/me/shop/.pipeline/runs/resume-0ac3/worktrees/build-share-sheet-1
HEAD 9cd683c9cd683c9cd683c9cd683c9cd683c9cd68
detached

worktree /Users/me/shop/.pipeline/runs/20261224-033219-fae5/worktrees/integration-1ee9db32
HEAD 1600892160089216008921600892160089216008
branch refs/heads/pipeline/20261224-033219-fae5

worktree /Users/me/shop-worktrees/try-something
HEAD 1111111111111111111111111111111111111111
branch refs/heads/try-something

worktree /Users/me/elsewhere/gone-run/worktrees/build-x-1
HEAD 2222222222222222222222222222222222222222
detached
`;

it("finds the main checkout and the pipeline's worktrees among git's", () => {
	const found = worktreesOf(PORCELAIN, new Set(["resume-0ac3", "20261224-033219-fae5"]));
	assert.equal(found.main, "/Users/me/shop");
	assert.deepEqual(found.rows, [
		{
			name: "build-share-sheet-1",
			run: "resume-0ac3",
			commit: "9cd683c9cd683c9cd683c9cd683c9cd683c9cd68",
			branch: null,
		},
		{
			name: "integration-1ee9db32",
			run: "20261224-033219-fae5",
			commit: "1600892160089216008921600892160089216008",
			branch: "pipeline/20261224-033219-fae5",
		},
	]);
	assert.equal(found.cut, false);
});

it("answers a checkout with no other worktree, and nothing for no output", () => {
	assert.deepEqual(worktreesOf("worktree /Users/me/shop\nHEAD abc\nbranch refs/heads/main\n", new Set()), {
		main: "/Users/me/shop",
		rows: [],
		cut: false,
	});
	assert.deepEqual(worktreesOf("", new Set()), { main: null, rows: [], cut: false });
});

it("keeps the pipeline's branches that are ahead", () => {
	const output = [
		"pipeline/resume-0ac3\t4 0",
		"pipeline/20261224-012048-c54e\t0 0",
		"pipeline/resume-330b\t1 12",
		"main\t3 0",
		"pipeline/odd\tx y",
		"",
	].join("\n");
	assert.deepEqual(branchesOf(output), {
		rows: [
			{ name: "pipeline/resume-0ac3", run: "resume-0ac3", ahead: 4 },
			{ name: "pipeline/resume-330b", run: "resume-330b", ahead: 1 },
		],
		cut: false,
	});
	assert.deepEqual(branchNames("pipeline/a\nmain\npipeline/b\npipeline/c\n", 2), {
		names: ["pipeline/a", "pipeline/b"],
		cut: true,
	});
});
