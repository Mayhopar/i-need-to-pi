import assert from "node:assert/strict";
import { it } from "node:test";
import type { Branch, Pipeline, Run, Task, Worker, Worktree } from "../facts.ts";
import { currentOf, liveOf, type Row, type Seen, span, viewOf } from "../words.ts";

const MIN = 60_000;
const NOW = 100_000_000;

const worker = (over: Partial<Worker> = {}): Worker => ({
	name: "pipeline-build-1",
	startedAt: NOW - 10 * MIN,
	lastActivityAt: NOW - MIN,
	nudged: false,
	...over,
});

const task = (id: string, status: string, over: Partial<Task> = {}): Task => ({
	id,
	status,
	attempt: 1,
	reason: null,
	handedIn: false,
	worker: status === "building" || status === "reviewing" ? worker({ name: `pipeline-${id}` }) : null,
	...over,
});

const run = (over: Partial<Run> = {}): Run => ({
	id: "resume-0ac3",
	status: "running",
	reason: null,
	createdAt: NOW - 30 * MIN,
	changedAt: NOW - 33_000,
	planned: true,
	leaseSeconds: 120,
	quietSeconds: 300,
	branch: "pipeline/resume-0ac3",
	planner: null,
	summary: null,
	tasks: [
		task("a", "accepted"),
		task("b", "accepted"),
		task("share-button", "building"),
		task("share-sheet", "building"),
		task("e", "pending"),
	],
	tasksCut: false,
	...over,
});

const tree = (name: string, of = "resume-0ac3", branch: string | null = null): Worktree => ({
	name,
	run: of,
	commit: "9cd683c1c313937efa914bf0f5ccd7ff2fe723a6",
	branch,
});

const facts = (over: Partial<Pipeline> = {}): Pipeline => ({
	kind: "pipeline",
	now: NOW,
	roam: true,
	run: run(),
	worktrees: [tree("build-share-button-1"), tree("build-share-sheet-1"), tree("old-1", "resume-f777")],
	worktreesCut: false,
	branches: [
		{ name: "pipeline/resume-0ac3", run: "resume-0ac3", ahead: 4 },
		{ name: "pipeline/resume-f777", run: "resume-f777", ahead: 1 },
	],
	branchesCut: false,
	...over,
});

const NOBODY: ReadonlyMap<string, Seen> = new Map();
/** The panel of a checkout with a pipeline: its run's row is always there. */
const of = (over: Partial<Pipeline> = {}, seen = NOBODY, tight = false) => {
	const view = viewOf(facts(over), seen, NOW, tight)!;
	return { ...view, run: view.run! };
};
const said = (row: Row) => [row.icon, row.name, row.value, row.tone];
const withRun = (over: Partial<Run>) => ({ run: run(over) });

it("writes a length of time in one unit", () => {
	assert.deepEqual([0, 33_000, 59_999, 10 * MIN, 119 * MIN, 47 * 60 * MIN, 72 * 60 * MIN].map(span), [
		"0s",
		"33s",
		"59s",
		"10m",
		"1h",
		"1d",
		"3d",
	]);
	assert.equal(span(-5), "0s");
});

it("says a ticking run is running, and when it last ticked", () => {
	const view = of();
	assert.deepEqual(said(view.run), ["working", "Running", "ticked 33s ago", "positive"]);
	assert.equal(view.note, null);
	assert.deepEqual(said(of({}, NOBODY, true).run), ["working", "Running", "33s ago", "positive"]);
	assert.deepEqual(said(of(withRun({ status: "summarizing" })).run), [
		"working",
		"Wrapping up",
		"ticked 33s ago",
		"positive",
	]);
});

it("warns of a run nobody ticks, past its lease", () => {
	const stale = withRun({ changedAt: NOW - 6 * MIN });
	const view = of(stale);
	assert.deepEqual(said(view.run), ["warning", "Running", "no tick for 6m", "warning"]);
	assert.equal(view.note, "It only moves while a chat watches it.");
	assert.deepEqual(said(of(stale, NOBODY, true).run), ["warning", "Running", "no tick 6m", "warning"]);
	// A checkout bound elsewhere: the warning without the line.
	assert.equal(of({ ...stale, roam: false }).note, null);
	// Within the lease it still ticks.
	assert.equal(of(withRun({ changedAt: NOW - 119_000 })).run.tone, "positive");
});

it("tells planning from planned by the task list, and lets a plan go after a day", () => {
	const planning = withRun({ status: "clarifying", planned: false, tasks: [], createdAt: NOW - 4 * MIN });
	assert.deepEqual(said(of(planning).run), ["working", "Planning", "4m", "normal"]);
	const planned = withRun({ status: "clarifying", planned: true, tasks: [], createdAt: NOW - 4 * MIN });
	assert.deepEqual(said(of(planned).run), ["planned", "Planned", "not started", "muted"]);
	const old = withRun({ status: "clarifying", planned: true, tasks: [], createdAt: NOW - 72 * 60 * MIN });
	assert.deepEqual(said(of(old).run), ["planned", "Planned", "3d ago", "muted"]);
	assert.deepEqual(
		[planning, planned, old].map(({ run: each }) => [currentOf(each, NOW), liveOf(each, NOW)]),
		[
			[true, true],
			[true, false],
			[false, false],
		],
	);
});

it("says how a run ended, and how long ago", () => {
	const ended = (status: string, over: Partial<Run> = {}) =>
		of(withRun({ status, changedAt: NOW - 2 * 60 * MIN, ...over }));
	assert.deepEqual(said(ended("completed").run), ["done", "Done", "2h ago", "positive"]);
	assert.deepEqual(said(ended("stopped").run), ["stopped", "Stopped", "2h ago", "muted"]);
	const failed = ended("failed", { reason: "summary timeout" });
	assert.deepEqual([...said(failed.run), failed.note], ["blocked", "Failed", "2h ago", "negative", "summary timeout"]);
	const held = ended("quarantined", { reason: "unconfirmed worker" });
	assert.deepEqual(
		[...said(held.run), held.note],
		["warning", "Quarantined", "2h ago", "warning", "unconfirmed worker"],
	);
	assert.deepEqual(said(ended("paused").run), ["stopped", "Paused", "", "muted"]);
});

it("names the first task blocked for a reason of its own", () => {
	const tasks = [
		task("a", "accepted"),
		task("rotation", "blocked", { reason: "review rejected 3 times" }),
		task("c", "blocked", { reason: "dependency_blocked" }),
		task("d", "blocked", { reason: "out of attempts" }),
	];
	const view = of(withRun({ status: "blocked", tasks, changedAt: NOW - 5 * MIN }));
	assert.deepEqual(said(view.run), ["blocked", "Blocked", "5m ago", "negative"]);
	assert.equal(view.note, "rotation: review rejected 3 times +1 more");
	const one = of(withRun({ status: "blocked", tasks: tasks.slice(0, 3) }));
	assert.equal(one.note, "rotation: review rejected 3 times");
	// Blocked with no task to blame: the run's own reason.
	assert.equal(of(withRun({ status: "blocked", tasks: [], reason: "tasks blocked" })).note, "tasks blocked");
});

it("lists build and review with their workers while the run runs", () => {
	const view = of();
	assert.equal(view.agents.label, "Agents · 2");
	assert.deepEqual(view.agents.rows.map(said), [
		["build", "Build", "2 working", "normal"],
		["review", "Review", "waiting", "muted"],
	]);
	assert.deepEqual(view.agents.rows[0]?.children?.map(said), [
		["working", "share-button", "10m", "normal"],
		["working", "share-sheet", "10m", "normal"],
	]);
	assert.equal(view.agents.rows[0]?.children?.[0]?.title, "share-button (pipeline-share-button) · 10m");
});

it("says which attempt a worker is on, where there is room", () => {
	const tasks = [task("a", "reviewing", { attempt: 2 })];
	assert.equal(of(withRun({ tasks })).agents.rows[1]?.children?.[0]?.value, "try 2 · 10m");
	assert.equal(of(withRun({ tasks }), NOBODY, true).agents.rows[1]?.children?.[0]?.value, "10m");
});

it("judges a worker in order: starting, finished, gone, quiet, working", () => {
	const seen = new Map<string, Seen>([
		["pipeline-ended", { kind: "idle", lastActivityAt: NOW - MIN, conversation: "c1" }],
		["pipeline-failed", { kind: "failed", lastActivityAt: NOW - MIN, conversation: "c2" }],
		["pipeline-silent", { kind: "busy", lastActivityAt: NOW - 14 * MIN, conversation: "c3" }],
		["pipeline-busy", { kind: "busy", lastActivityAt: NOW - 10_000, conversation: "c4" }],
		["pipeline-fresh", { kind: "idle", lastActivityAt: 0, conversation: "c5" }],
	]);
	const long = { startedAt: NOW - 40 * MIN, lastActivityAt: NOW - 20 * MIN };
	const tasks = [
		task("starting", "building", { worker: worker({ name: null, startedAt: null, lastActivityAt: null }) }),
		task("handed-in", "building", { handedIn: true }),
		task("ended", "building"),
		task("failed", "building"),
		// The run's last sign is 20 minutes old, Pi's 14: the later one counts.
		task("silent", "building", { worker: worker({ name: "pipeline-silent", ...long }) }),
		// The run saw nothing for long, but Pi saw it ten seconds ago: at work.
		task("busy", "building", { worker: worker({ name: "pipeline-busy", ...long }) }),
		task("fresh", "building"),
	];
	const view = of(withRun({ tasks }), seen);
	assert.deepEqual(
		view.agents.rows[0]?.children?.map((row) => [row.name, row.icon, row.value, row.tone]),
		[
			["starting", "planned", "starting", "muted"],
			["handed-in", "done", "finished", "muted"],
			["ended", "done", "finished", "muted"],
			["failed", "blocked", "gone", "negative"],
			["silent", "quiet", "quiet 14m", "warning"],
			["busy", "working", "40m", "normal"],
			["fresh", "working", "10m", "normal"],
		],
	);
	// One gone outweighs one quiet in the role's word; the count is of those at work (quiet ones too).
	assert.deepEqual(said(view.agents.rows[0]!), ["build", "Build", "1 gone", "negative"]);
	assert.equal(view.agents.label, "Agents · 3");
	// Only this session's subagents open a tab.
	assert.deepEqual(
		view.agents.rows[0]?.children?.map((row) => row.conversation),
		[undefined, undefined, "c1", "c2", "c3", "c4", "c5"],
	);
});

it("without Pi's view, calls a worker quiet only after the pipeline's own nudge, as of its last tick", () => {
	const silent = { lastActivityAt: NOW - 20 * MIN, startedAt: NOW - 40 * MIN };
	const tasks = [
		task("nudged", "building", { worker: worker({ ...silent, nudged: true }) }),
		task("not-nudged", "building", { worker: worker(silent) }),
	];
	// The run ticked 33 s ago: quiet for what it knew then.
	assert.deepEqual(
		of(withRun({ tasks })).agents.rows[0]?.children?.map((row) => row.value),
		["quiet 19m", "40m"],
	);
	// The run stopped ticking 18 minutes ago, two minutes after the worker's last sign: no worker turns quiet by that.
	const stale = of(withRun({ tasks, changedAt: NOW - 18 * MIN }));
	assert.deepEqual(
		stale.agents.rows[0]?.children?.map((row) => row.value),
		["40m", "40m"],
	);
	assert.equal(stale.run.value, "no tick for 18m");
});

it("says what a role's only worker is at when nobody works, and waiting with none", () => {
	const tasks = [task("a", "building", { handedIn: true })];
	const view = of(withRun({ tasks }));
	assert.deepEqual(view.agents.rows.map(said), [
		["build", "Build", "finished", "muted"],
		["review", "Review", "waiting", "muted"],
	]);
	assert.equal(view.agents.label, "Agents");
});

it("shows the planner while planning and the summary's worker while wrapping up", () => {
	const planning = of(
		withRun({ status: "clarifying", planned: false, tasks: [], planner: worker({ name: "pipeline-clarify-1" }) }),
	);
	assert.deepEqual(planning.agents.rows.map(said), [["plan", "Plan", "1 working", "normal"]]);
	assert.deepEqual(planning.agents.rows[0]?.children?.map(said), [["working", "plan", "10m", "normal"]]);
	const wrapping = of(withRun({ status: "summarizing", summary: worker({ name: "pipeline-summary-1" }) }));
	assert.deepEqual(wrapping.agents.rows.map(said), [["summary", "Summary", "1 working", "normal"]]);
});

it("says none running for a run that isn't live", () => {
	for (const over of [{ status: "blocked" }, { status: "completed" }, { status: "clarifying", planned: true }])
		assert.deepEqual(of(withRun(over)).agents, {
			label: "Agents",
			rows: [
				{ key: "none", icon: "stopped", name: "None running", value: "", tone: "muted", title: "None running" },
			],
		});
});

it("counts tasks in a bar, and marks them done once all are accepted", () => {
	const [tasks] = of().work;
	assert.deepEqual(said(tasks!), ["tasks", "Tasks", "2/5", "normal"]);
	assert.deepEqual(tasks?.bar, { accepted: 2, active: 2, bad: 0, pending: 1 });
	assert.equal(tasks?.folds, true);
	const all = of(withRun({ status: "completed", tasks: [task("a", "accepted"), task("b", "accepted")] })).work[0];
	assert.deepEqual(said(all!), ["done", "Tasks", "2/2", "positive"]);
	const blocked = of(withRun({ tasks: [task("a", "accepted"), task("b", "blocked"), task("c", "failed")] })).work[0];
	assert.deepEqual(blocked?.bar, { accepted: 1, active: 0, bad: 2, pending: 0 });
	// No tasks yet: no row.
	assert.deepEqual(
		of(withRun({ status: "clarifying", planned: false, tasks: [] })).work.map((row) => row.key),
		["worktrees", "unmerged"],
	);
});

it("counts the newest run's worktrees and the older ones while the run goes on", () => {
	const row = (over: Partial<Pipeline>, tight = false) =>
		said(of(over, NOBODY, tight).work.find((each) => each.key === "worktrees")!);
	assert.deepEqual(row({}), ["worktrees", "Worktrees", "2 · 1 old", "normal"]);
	assert.deepEqual(row({ worktrees: [tree("a"), tree("b")] }), ["worktrees", "Worktrees", "2", "normal"]);
	assert.deepEqual(row({ worktrees: [tree("x", "resume-f777")] }), ["worktrees", "Worktrees", "1 old", "normal"]);
	assert.deepEqual(row({ worktrees: [] }), ["worktrees", "Worktrees", "none", "muted"]);
	// Once the run is over, all of them are left over.
	const over = { run: run({ status: "completed" }) };
	assert.deepEqual(row(over), ["worktrees", "Worktrees", "3 left over", "warning"]);
	assert.deepEqual(row(over, true), ["worktrees", "Worktrees", "3 left", "warning"]);
	assert.deepEqual(row({ ...over, worktreesCut: true }), ["worktrees", "Worktrees", "3+ left over", "warning"]);
});

it("counts the commits the current branch lacks, and the older branches", () => {
	const row = (over: Partial<Pipeline>, tight = false) =>
		said(of(over, NOBODY, tight).work.find((each) => each.key === "unmerged")!);
	const own: Branch = { name: "pipeline/resume-0ac3", run: "resume-0ac3", ahead: 4 };
	const older: Branch = { name: "pipeline/resume-f777", run: "resume-f777", ahead: 1 };
	assert.deepEqual(row({}), ["unmerged", "Unmerged", "4 commits · 1 older", "normal"]);
	// A tight panel has room for the count alone; the tooltip keeps the words.
	assert.deepEqual(row({}, true), ["unmerged", "Unmerged", "4", "normal"]);
	assert.equal(
		of({}, NOBODY, true).work.find((each) => each.key === "unmerged")?.title,
		"Unmerged · 4 commits · 1 older",
	);
	assert.deepEqual(row({ branches: [{ ...own, ahead: 1 }] }), ["unmerged", "Unmerged", "1 commit", "normal"]);
	assert.deepEqual(row({ branches: [older] }), ["unmerged", "Unmerged", "1 older", "normal"]);
	assert.deepEqual(row({ branches: [] }), ["unmerged", "Unmerged", "none", "muted"]);
	assert.deepEqual(row({ run: run({ status: "blocked" }) }), [
		"unmerged",
		"Unmerged",
		"4 commits · 1 older",
		"warning",
	]);
});

it("folds a list under each work row: the tasks, the worktrees by run, the unmerged branches", () => {
	const tasks = [
		task("a", "accepted"),
		task("b", "building", { attempt: 2 }),
		task("c", "blocked", { reason: "review rejected" }),
		task("d", "pending"),
		task("e", "reviewing"),
	];
	const work = (tight: boolean) => of(withRun({ tasks }), NOBODY, tight).work;
	const [tasksRow, trees, unmerged] = work(false);
	assert.deepEqual([tasksRow?.folds, trees?.folds, unmerged?.folds], [true, true, true]);
	assert.deepEqual(
		tasksRow?.children?.map((row) => [row.icon, row.name, row.value, row.tone, row.title]),
		[
			["done", "a", "accepted", "positive", "a · accepted"],
			["build", "b", "building", "normal", "b · building · try 2"],
			["blocked", "c", "blocked", "negative", "c · blocked: review rejected"],
			["planned", "d", "pending", "muted", "d · pending"],
			["review", "e", "reviewing", "normal", "e · reviewing"],
		],
	);
	// The newest run's worktrees first, each run's under its name.
	assert.deepEqual(
		trees?.children?.map((row) => [row.heading === true ? "run" : "tree", row.name, row.value]),
		[
			["run", "resume-0ac3", "newest"],
			["tree", "build-share-button-1", "9cd683c"],
			["tree", "build-share-sheet-1", "9cd683c"],
			["run", "resume-f777", ""],
			["tree", "old-1", "9cd683c"],
		],
	);
	assert.equal(trees?.children?.[1]?.title, "build-share-button-1 · no branch · 9cd683c · run resume-0ac3");
	assert.equal(trees?.children?.[0]?.keeps, "start");
	assert.equal(
		trees?.children?.every((row) => row.icon === null),
		true,
	);
	assert.deepEqual(
		unmerged?.children?.map((row) => [row.name, row.value, row.title]),
		[
			["resume-0ac3", "4 commits", "pipeline/resume-0ac3 · 4 commits"],
			["resume-f777", "1 commit", "pipeline/resume-f777 · 1 commit"],
		],
	);
	// A tight panel keeps the names and drops what stands beside them, but a count.
	const [tightTasks, tightTrees, tightUnmerged] = work(true);
	assert.deepEqual(
		[tightTasks, tightTrees].map((row) =>
			row?.children?.filter((child) => child.heading !== true).map((child) => child.value),
		),
		[
			["", "", "", "", ""],
			["", "", ""],
		],
	);
	assert.deepEqual(
		tightUnmerged?.children?.map((row) => row.value),
		["4", "1"],
	);
});

it("folds nothing where there is nothing to list", () => {
	const [trees, unmerged] = of({ worktrees: [], branches: [], ...withRun({ tasks: [] }) }).work;
	assert.deepEqual([trees?.key, trees?.folds, trees?.children], ["worktrees", undefined, undefined]);
	assert.deepEqual([unmerged?.key, unmerged?.folds, unmerged?.children], ["unmerged", undefined, undefined]);
});

it("has nothing to say once the run is over and nothing is left", () => {
	const clean = { worktrees: [], branches: [] };
	assert.equal(viewOf(facts({ ...clean, run: run({ status: "completed" }) }), NOBODY, NOW, false), null);
	assert.equal(viewOf(facts({ ...clean, run: run({ status: "blocked" }) }), NOBODY, NOW, false), null);
	// A plan nobody started holds the panel for a day, not longer.
	const plan = (age: number) => run({ status: "clarifying", planned: true, tasks: [], createdAt: NOW - age });
	assert.notEqual(viewOf(facts({ ...clean, run: plan(MIN) }), NOBODY, NOW, false), null);
	assert.equal(viewOf(facts({ ...clean, run: plan(25 * 60 * MIN) }), NOBODY, NOW, false), null);
	// A live run with nothing made yet still shows; so does a finished one that left something.
	assert.notEqual(viewOf(facts(clean), NOBODY, NOW, false), null);
	assert.notEqual(viewOf(facts({ branches: [], run: run({ status: "completed" }) }), NOBODY, NOW, false), null);
});

it("says it can't read the run, and claims nothing of it", () => {
	for (const view of [viewOf(facts({ run: null }), NOBODY, NOW, false), viewOf(facts(), NOBODY, NOW, false, true)]) {
		assert.deepEqual(said(view!.run!), ["stopped", "Can't read the run", "", "muted"]);
		assert.equal(view?.note, null);
		assert.equal(view?.agents.rows[0]?.name, "None running");
		assert.deepEqual(
			view?.work.map((row) => [row.key, row.value]),
			[
				["worktrees", "3 left over"],
				["unmerged", "2 older"],
			],
		);
	}
});

const pi = (kind: Seen["kind"], ago: number, conversation: string): Seen => ({
	kind,
	lastActivityAt: ago === 0 ? 0 : NOW - ago,
	conversation,
});

it("lists the chat's own subagents: the ones at work, then the failed ones", () => {
	const seen = new Map<string, Seen>([
		["reviewer", pi("failed", 30 * MIN, "c1")],
		["ui-planner", pi("busy", 20_000, "c2")],
		["digger", pi("busy", 9 * MIN, "c3")],
		["starter", pi("idle", 0, "c4")],
		["finished", pi("idle", MIN, "c5")],
		["halted", pi("stopped", MIN, "c6")],
	]);
	const view = of({ run: run({ status: "completed" }) }, seen);
	assert.equal(view.agents.label, "Agents · 3");
	assert.deepEqual(view.agents.rows.map(said), [["subagents", "Subagents", "1 quiet", "warning"]]);
	assert.deepEqual(
		view.agents.rows[0]?.children?.map((row) => [
			row.icon,
			row.name,
			row.value,
			row.tone,
			row.conversation,
			row.keeps,
		]),
		[
			["working", "starter", "", "normal", "c4", "start"],
			["working", "ui-planner", "", "normal", "c2", "start"],
			["quiet", "digger", "quiet 9m", "warning", "c3", "start"],
			["blocked", "reviewer", "failed", "negative", "c1", "start"],
		],
	);
	assert.equal(view.agents.rows[0]?.children?.[1]?.title, "ui-planner · working");
});

it("counts the subagents at work first, and says failed only when none works", () => {
	const row = (seen: ReadonlyMap<string, Seen>) =>
		said(of({ run: run({ status: "completed" }) }, seen).agents.rows[0]!);
	const failed: [string, Seen] = ["reviewer", pi("failed", MIN, "c1")];
	assert.deepEqual(row(new Map([failed, ["a", pi("busy", 1000, "c2")], ["b", pi("busy", 1000, "c3")]])), [
		"subagents",
		"Subagents",
		"2 working",
		"normal",
	]);
	assert.deepEqual(row(new Map([failed])), ["subagents", "Subagents", "1 failed", "negative"]);
	// Nobody at work and nobody failed: as before.
	assert.equal(
		of({ run: run({ status: "completed" }) }, new Map([["done", pi("idle", MIN, "c1")]])).agents.rows[0]?.name,
		"None running",
	);
});

it("keeps the live run's workers under their roles, and the other subagents after them", () => {
	const seen = new Map<string, Seen>([
		["pipeline-share-button", pi("busy", 5000, "w1")],
		["pipeline-share-sheet", pi("busy", 5000, "w2")],
		["ui-planner", pi("busy", 5000, "c1")],
		// Workers of earlier runs: a failed one is that run's story, one still at work is worth a row.
		["pipeline-build-old1", pi("failed", 5 * 60 * MIN, "o1")],
		["pipeline-build-old2", pi("busy", 5000, "o2")],
	]);
	const view = of({}, seen);
	assert.equal(view.agents.label, "Agents · 4");
	assert.deepEqual(view.agents.rows.map(said), [
		["build", "Build", "2 working", "normal"],
		["review", "Review", "waiting", "muted"],
		["subagents", "Subagents", "2 working", "normal"],
	]);
	assert.deepEqual(
		view.agents.rows[2]?.children?.map((row) => row.name),
		["pipeline-build-old2", "ui-planner"],
	);
});

it("shows the agents alone where there is no pipeline to speak of, for as long as one is at work", () => {
	const working = new Map<string, Seen>([
		["ui-planner", pi("busy", 5000, "c1")],
		["reviewer", pi("failed", MIN, "c2")],
	]);
	for (const none of [null, facts({ worktrees: [], branches: [], run: run({ status: "completed" }) })]) {
		const view = viewOf(none, working, NOW, false)!;
		assert.equal(view.run, null);
		assert.equal(view.note, null);
		assert.deepEqual(view.work, []);
		assert.equal(view.agents.label, "Agents · 1");
		assert.deepEqual(view.agents.rows.map(said), [["subagents", "Subagents", "1 working", "normal"]]);
		// Nobody at work: a failed subagent alone doesn't hold the panel.
		assert.equal(viewOf(none, new Map([["reviewer", pi("failed", MIN, "c2")]]), NOW, false), null);
		assert.equal(viewOf(none, NOBODY, NOW, false), null);
	}
});
