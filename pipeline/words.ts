// What the panel says: a checkout's pipeline (facts.ts) and what Pi knows of the run's workers as the rows to draw,
// in words. Pure: the panel (panel.tsx) draws what this answers and decides nothing.
//
// Three sections. Pipeline: the newest run in one row, sometimes a line under it. Agents: who works, the run's
// workers by role and the chat's other subagents, each a child row. Work: the tasks, the pipeline's worktrees and what
// is unmerged, each row folding its list: a press shows it below, indented as a role's workers are. A stall is claimed
// only from what was read: a run nobody ticks is the run row's to say, a worker gone quiet or gone is its own row's.
// With no pipeline to speak of, the Agents section stands alone for as long as a subagent of the chat is at work.

import { type Pipeline, QUIET_SECONDS, type Run, type Task, type Worker } from "./facts.ts";

export type Tone = "normal" | "muted" | "positive" | "warning" | "negative";

export type IconName =
	| "working"
	| "done"
	| "blocked"
	| "warning"
	| "stopped"
	| "planned"
	| "plan"
	| "build"
	| "review"
	| "summary"
	| "subagents"
	| "quiet"
	| "tasks"
	| "worktrees"
	| "unmerged";

/**
 * What Pi knows of a subagent of this session, by its name: its run, its newest entry's time (0: none yet), its
 * conversation (to open its tab).
 */
export type Seen = {
	readonly kind: "busy" | "idle" | "failed" | "stopped";
	readonly lastActivityAt: number;
	readonly conversation: string;
};

/** The tasks' bar: how many are accepted, in progress, blocked or failed, and still to do. */
export type Bar = {
	readonly accepted: number;
	readonly active: number;
	readonly bad: number;
	readonly pending: number;
};

/** One row: an icon, a name, a word or figure at its right, and what a press does (nothing where none is given). */
export type Row = {
	readonly key: string;
	/** None: a row of a list that needs none. */
	readonly icon: IconName | null;
	readonly name: string;
	readonly value: string;
	readonly tone: Tone;
	/** Its whole name and words: its tooltip, since a tight panel cuts both. */
	readonly title: string;
	/** The rows hung under it, indented: a role's workers, a Work row's list. */
	readonly children?: readonly Row[];
	/** Its children show only once it is pressed, and go again at the next press. */
	readonly folds?: true;
	/** Among children: no row of its own but the name of the group that follows (a run's worktrees). */
	readonly heading?: true;
	/** Which end of a child's name stays where it doesn't fit: its end (left out), or its start. */
	readonly keeps?: "start";
	/** A worker that is a subagent of this session: a press opens its tab. */
	readonly conversation?: string;
	readonly bar?: Bar;
};

/** The panel (see the file's head). */
export type View = {
	/** The run's row; null: no pipeline to speak of, the Agents section stands alone. */
	readonly run: Row | null;
	/** The line under the run's row. */
	readonly note: string | null;
	readonly agents: { readonly label: string; readonly rows: readonly Row[] };
	readonly work: readonly Row[];
};

/** After how long a plan nobody started stops being current: the pipeline's own ceiling for a goal. */
export const PLAN_MS = 24 * 60 * 60_000;

/** A length of time in one unit: `33s`, `10m`, `2h`, `3d`. */
export function span(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

/** Whether `run` still goes on at `now`: running, wrapping up, or planned or planning for less than a day. */
export function currentOf(run: Run, now: number): boolean {
	if (run.status === "running" || run.status === "summarizing") return true;
	return run.status === "clarifying" && now - (run.createdAt ?? run.changedAt) < PLAN_MS;
}

/** Whether `run` changes by itself at `now`: current, and not a plan waiting for someone to start it. */
export function liveOf(run: Run, now: number): boolean {
	return currentOf(run, now) && !(run.status === "clarifying" && run.planned);
}

/** Whether nobody has ticked `run` for longer than its lease at `now`. */
function staleOf(run: Run, now: number): boolean {
	return (run.status === "running" || run.status === "summarizing") && now - run.changedAt > run.leaseSeconds * 1000;
}

const titled = (name: string, value: string): string => (value === "" ? name : `${name} · ${value}`);

const capital = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1);

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

/** A count that was cut at its bound: `100+`. */
const counted = (count: number, cut: boolean): string => `${count}${cut ? "+" : ""}`;

/** The run's row and the line under it. */
function runRow(facts: Pipeline, run: Run, now: number, tight: boolean): { row: Row; note: string | null } {
	const make = (icon: IconName, name: string, value: string, tone: Tone, note: string | null = null) => ({
		row: { key: "run", icon, name, value, tone, title: titled(`${name} (${run.id})`, note ?? value) },
		note,
	});
	const changed = `${span(now - run.changedAt)} ago`;
	switch (run.status) {
		case "clarifying": {
			const since = now - (run.createdAt ?? run.changedAt);
			const name = run.planned ? "Planned" : "Planning";
			if (since >= PLAN_MS) return make("planned", name, `${span(since)} ago`, "muted");
			return run.planned
				? make("planned", name, "not started", "muted")
				: make("working", name, span(since), "normal");
		}
		case "running":
		case "summarizing": {
			const name = run.status === "running" ? "Running" : "Wrapping up";
			const since = span(now - run.changedAt);
			if (!staleOf(run, now))
				return make("working", name, tight ? `${since} ago` : `ticked ${since} ago`, "positive");
			return {
				...make("warning", name, tight ? `no tick ${since}` : `no tick for ${since}`, "warning"),
				// Only a checkout bound to Pi is ticked by a chat's watch alone.
				note: facts.roam ? "It only moves while a chat watches it." : null,
			};
		}
		case "completed":
			return make("done", "Done", changed, "positive");
		case "blocked":
			return { ...make("blocked", "Blocked", changed, "negative"), note: blockerOf(run) };
		case "failed":
			return { ...make("blocked", "Failed", changed, "negative"), note: run.reason };
		case "quarantined":
			return { ...make("warning", "Quarantined", changed, "warning"), note: run.reason };
		case "stopped":
			return make("stopped", "Stopped", changed, "muted");
		default:
			return make("stopped", capital(run.status), "", "muted");
	}
}

/** The first task blocked for a reason of its own, and how many more there are; none: null. */
function blockerOf(run: Run): string | null {
	const own = run.tasks.filter((task) => task.status === "blocked" && task.reason !== "dependency_blocked");
	const [first] = own;
	if (first === undefined) return run.reason;
	const words = first.reason === null ? first.id : `${first.id}: ${first.reason}`;
	return own.length === 1 ? words : `${words} +${own.length - 1} more`;
}

/** How a worker stands (see `workerRow`). */
type Standing = "starting" | "finished" | "gone" | "quiet" | "working";

/**
 * One worker's row and how it stands, the first that holds: starting (no name yet), finished (its work is in and the
 * run has yet to take it: `handedIn`, or Pi says it ended its turn), gone (Pi says it failed or was stopped), quiet
 * (nothing seen from it for the run's quiet time), working. Quiet is measured from what can be known: for a subagent
 * of this session now, against the later of Pi's last entry and the run's last sign; for any other worker from the
 * run's files alone as of its last tick, and only once the pipeline itself asked it for a sign of life.
 */
function workerRow(
	key: string,
	name: string,
	worker: Worker,
	extra: { readonly handedIn: boolean; readonly attempt: number },
	run: Run,
	seen: ReadonlyMap<string, Seen>,
	now: number,
	tight: boolean,
): { row: Row; standing: Standing } {
	const pi = worker.name === null ? undefined : seen.get(worker.name);
	const make = (standing: Standing, icon: IconName, value: string, tone: Tone) => ({
		standing,
		row: {
			key,
			icon,
			name,
			value,
			tone,
			title: titled(worker.name === null ? name : `${name} (${worker.name})`, value),
			...(pi === undefined ? {} : { conversation: pi.conversation }),
		},
	});
	if (worker.name === null) return make("starting", "planned", "starting", "muted");
	if (extra.handedIn || (pi?.kind === "idle" && pi.lastActivityAt > 0))
		return make("finished", "done", "finished", "muted");
	if (pi?.kind === "failed" || pi?.kind === "stopped") return make("gone", "blocked", "gone", "negative");
	// The run's last sign of it (its attempt's start counts as one), and Pi's where it has one.
	const sign = Math.max(worker.lastActivityAt ?? 0, worker.startedAt ?? 0);
	const last = pi === undefined ? sign : Math.max(sign, pi.lastActivityAt);
	// Without Pi's view only what the run knew at its last tick counts, and only after its own nudge.
	const silent = last === 0 ? 0 : pi !== undefined ? now - last : worker.nudged ? run.changedAt - last : 0;
	if (silent >= run.quietSeconds * 1000) return make("quiet", "quiet", `quiet ${span(silent)}`, "warning");
	const since = worker.startedAt === null ? "" : span(now - worker.startedAt);
	const value = extra.attempt > 1 && !tight && since !== "" ? `try ${extra.attempt} · ${since}` : since;
	return make("working", "working", value, "normal");
}

/**
 * A role's row over its workers' rows. A worker the run counts on and that is gone outweighs the others in the role's
 * words; among the chat's own subagents (`failed`: their word for it) the ones at work come first.
 */
function roleRow(
	key: string,
	icon: IconName,
	name: string,
	workers: readonly { row: Row; standing: Standing }[],
	failed?: "failed",
): { row: Row; atWork: number } {
	const count = (standing: Standing) => workers.filter((worker) => worker.standing === standing).length;
	const gone = count("gone");
	const quiet = count("quiet");
	const working = count("working");
	const [value, tone]: [string, Tone] =
		gone > 0 && (failed === undefined || quiet + working === 0)
			? [`${gone} ${failed ?? "gone"}`, "negative"]
			: quiet > 0
				? [`${quiet} quiet`, "warning"]
				: working > 0
					? [`${working} working`, "normal"]
					: // Nobody at work: what its first worker is at (starting, finished), else waiting.
						[workers[0]?.row.value ?? "waiting", "muted"];
	return {
		row: { key, icon, name, value, tone, title: titled(name, value), children: workers.map((worker) => worker.row) },
		atWork: working + quiet,
	};
}

/** How the pipeline names its workers: one of an earlier run is listed among the chat's subagents only while at work. */
const WORKERS = "pipeline-";

/**
 * The chat's subagents that are no worker of the live run (`taken`: those are their roles' rows), as rows: the ones
 * at work (quiet where Pi has seen nothing new from one for `quiet` ms), then the failed ones. One that ended its
 * turn or was stopped is not listed, nor a failed worker of an earlier run.
 */
function subagentRows(
	seen: ReadonlyMap<string, Seen>,
	taken: ReadonlySet<string>,
	quiet: number,
	now: number,
): { row: Row; standing: Standing }[] {
	const rows: { row: Row; standing: Standing }[] = [];
	for (const [name, pi] of seen) {
		if (taken.has(name)) continue;
		const make = (standing: Standing, icon: IconName, value: string, tone: Tone) =>
			rows.push({
				standing,
				row: {
					key: `agent:${name}`,
					icon,
					name,
					value,
					tone,
					title: titled(name, value === "" ? "working" : value),
					conversation: pi.conversation,
					keeps: "start",
				},
			});
		// Idle with no entry yet is one being started: at work, as Pi's own bar counts it.
		if (pi.kind === "busy" || (pi.kind === "idle" && pi.lastActivityAt === 0)) {
			const silent = pi.lastActivityAt > 0 ? now - pi.lastActivityAt : 0;
			if (silent >= quiet) make("quiet", "quiet", `quiet ${span(silent)}`, "warning");
			else make("working", "working", "", "normal");
		} else if (pi.kind === "failed" && !name.startsWith(WORKERS)) make("gone", "blocked", "failed", "negative");
	}
	const order: Readonly<Record<Standing, number>> = { working: 0, quiet: 1, starting: 2, finished: 3, gone: 4 };
	return rows.sort((a, b) => order[a.standing] - order[b.standing] || (a.row.name < b.row.name ? -1 : 1));
}

/**
 * The Agents section: the roles of the run's phase with their workers, then the chat's other subagents, and how many
 * are at work; `busy`: one of those other subagents is.
 */
function agentsOf(
	run: Run | null,
	seen: ReadonlyMap<string, Seen>,
	now: number,
	tight: boolean,
): View["agents"] & { readonly busy: boolean } {
	const live = run !== null && liveOf(run, now);
	const once = { handedIn: false, attempt: 1 };
	const roles: { row: Row; atWork: number }[] = [];
	const taken = new Set<string>();
	if (run !== null && live) {
		for (const worker of [run.planner, run.summary, ...run.tasks.map((task) => task.worker)])
			if (worker !== null && worker.name !== null) taken.add(worker.name);
		if (run.status === "clarifying") {
			const planner =
				run.planner === null ? [] : [workerRow("plan", "plan", run.planner, once, run, seen, now, tight)];
			roles.push(roleRow("role:plan", "plan", "Plan", planner));
		} else if (run.status === "summarizing") {
			const summary =
				run.summary === null ? [] : [workerRow("summary", "summary", run.summary, once, run, seen, now, tight)];
			roles.push(roleRow("role:summary", "summary", "Summary", summary));
		} else {
			const of = (status: string) =>
				run.tasks.flatMap((task) =>
					task.status === status && task.worker !== null
						? [workerRow(`${status}:${task.id}`, task.id, task.worker, task, run, seen, now, tight)]
						: [],
				);
			roles.push(roleRow("role:build", "build", "Build", of("building")));
			roles.push(roleRow("role:review", "review", "Review", of("reviewing")));
		}
	}
	const others = subagentRows(seen, taken, (run?.quietSeconds ?? QUIET_SECONDS) * 1000, now);
	const subagents =
		others.length === 0 ? undefined : roleRow("role:subagents", "subagents", "Subagents", others, "failed");
	if (subagents !== undefined) roles.push(subagents);
	const atWork = roles.reduce((sum, role) => sum + role.atWork, 0);
	return {
		label: atWork > 0 ? `Agents · ${atWork}` : "Agents",
		rows:
			roles.length > 0
				? roles.map((role) => role.row)
				: [{ key: "none", icon: "stopped", name: "None running", value: "", tone: "muted", title: "None running" }],
		busy: subagents !== undefined && subagents.atWork > 0,
	};
}

/**
 * A task as a row of the Tasks' list: its icon says how it stands, its words too where there is room; its reason and
 * its attempt are its tooltip's.
 */
function taskRow(task: Task, tight: boolean): Row {
	const tried = task.attempt > 1 ? ` · try ${task.attempt}` : "";
	const why = task.reason === null ? "" : `: ${task.reason}`;
	const [icon, tone]: [IconName, Tone] =
		task.status === "accepted"
			? ["done", "positive"]
			: task.status === "building"
				? ["build", "normal"]
				: task.status === "reviewing"
					? ["review", "normal"]
					: task.status === "blocked" || task.status === "failed"
						? ["blocked", "negative"]
						: task.status === "pending"
							? ["planned", "muted"]
							: ["stopped", "muted"];
	return {
		key: `task:${task.id}`,
		icon,
		name: task.id,
		value: tight ? "" : task.status,
		tone,
		title: titled(task.id, `${task.status}${tried}${why}`),
	};
}

/** The Work section's rows, each folding its list. */
function workOf(facts: Pipeline, run: Run | null, current: boolean, tight: boolean): Row[] {
	const rows: Row[] = [];
	if (run !== null && run.tasks.length > 0) {
		const of = (...statuses: string[]) => run.tasks.filter((task) => statuses.includes(task.status)).length;
		const accepted = of("accepted");
		const active = of("building", "reviewing");
		const bad = of("blocked", "failed");
		const all = run.tasks.length;
		const value = `${accepted}/${counted(all, run.tasksCut)}`;
		rows.push({
			key: "tasks",
			icon: accepted === all && !run.tasksCut ? "done" : "tasks",
			name: "Tasks",
			value,
			tone: accepted === all && !run.tasksCut ? "positive" : "normal",
			title: titled("Tasks", `${value} accepted`),
			bar: { accepted, active, bad, pending: all - accepted - active - bad },
			children: run.tasks.map((task) => taskRow(task, tight)),
			folds: true,
		});
	}

	const mine = run === null ? 0 : facts.worktrees.filter((tree) => tree.run === run.id).length;
	const others = facts.worktrees.length - mine;
	const total = counted(facts.worktrees.length, facts.worktreesCut);
	const [trees, treesTone]: [string, Tone] =
		facts.worktrees.length === 0
			? ["none", "muted"]
			: !current
				? [tight ? `${total} left` : `${total} left over`, "warning"]
				: others === 0
					? [`${mine}`, "normal"]
					: mine === 0
						? [`${counted(others, facts.worktreesCut)} old`, "normal"]
						: [`${mine} · ${counted(others, facts.worktreesCut)} old`, "normal"];
	// The newest run's first, then the others by name, newest names first (a run's name starts with its date or `resume`).
	const runs = [...new Set(facts.worktrees.map((tree) => tree.run))].sort((a, b) =>
		a === run?.id ? -1 : b === run?.id ? 1 : a < b ? 1 : -1,
	);
	const folders = runs.flatMap((id): Row[] => {
		const own = facts.worktrees.filter((tree) => tree.run === id);
		const heading: Row = {
			key: `run:${id}`,
			icon: null,
			name: id,
			value: id === run?.id ? "newest" : "",
			tone: "muted",
			title: titled(`Run ${id}`, plural(own.length, "worktree")),
			heading: true,
			keeps: "start",
		};
		return [
			heading,
			...own.map((tree): Row => {
				const commit = tree.commit.slice(0, 7);
				return {
					key: `tree:${id}/${tree.name}`,
					icon: null,
					name: tree.name,
					value: tight ? "" : commit,
					tone: "normal",
					title: titled(tree.name, `${tree.branch ?? "no branch"} · ${commit} · run ${id}`),
				};
			}),
		];
	});
	rows.push({
		key: "worktrees",
		icon: "worktrees",
		name: "Worktrees",
		value: trees,
		tone: treesTone,
		title: titled("Worktrees", trees),
		...(folders.length === 0 ? {} : { children: folders, folds: true as const }),
	});

	const own =
		run === null || run.branch === null ? undefined : facts.branches.find((each) => each.name === run.branch);
	const older = facts.branches.length - (own === undefined ? 0 : 1);
	const olderWords = `${counted(older, facts.branchesCut)} older`;
	const [unmerged, unmergedTone]: [string, Tone] =
		own === undefined
			? older === 0
				? ["none", "muted"]
				: [olderWords, current ? "normal" : "warning"]
			: [
					// A tight panel has room for the count alone; the tooltip and the list below say the rest.
					tight
						? `${own.ahead}`
						: older > 0
							? `${plural(own.ahead, "commit")} · ${olderWords}`
							: plural(own.ahead, "commit"),
					current ? "normal" : "warning",
				];
	rows.push({
		key: "unmerged",
		icon: "unmerged",
		name: "Unmerged",
		value: unmerged,
		tone: unmergedTone,
		title: titled(
			"Unmerged",
			own === undefined
				? unmerged
				: older === 0
					? plural(own.ahead, "commit")
					: `${plural(own.ahead, "commit")} · ${olderWords}`,
		),
		...(facts.branches.length === 0
			? {}
			: {
					children: [...facts.branches]
						.sort((a, b) => (a.name === run?.branch ? -1 : b.name === run?.branch ? 1 : a.name < b.name ? 1 : -1))
						.map(
							(each): Row => ({
								key: `branch:${each.name}`,
								icon: null,
								name: each.run,
								value: tight ? `${each.ahead}` : plural(each.ahead, "commit"),
								tone: "normal",
								title: titled(each.name, plural(each.ahead, "commit")),
								keeps: "start",
							}),
						),
					folds: true as const,
				}),
	});
	return rows;
}

/**
 * The panel of `facts` (null: the chat's checkout has no pipeline) at `now` (the machine's clock), with what Pi knows
 * of this session's subagents by name (`seen`), in its tight form or not; `unreadable`: the last reads failed, so
 * nothing is said of the run and no time counts on. Null: nothing to say (no pipeline, or its newest run is over and
 * left nothing, and no subagent of the chat is at work).
 */
export function viewOf(
	facts: Pipeline | null,
	seen: ReadonlyMap<string, Seen>,
	now: number,
	tight: boolean,
	unreadable = false,
): View | null {
	const run = facts === null || unreadable ? null : facts.run;
	const current = run !== null && currentOf(run, now);
	// The pipeline has something to say: its run can't be read, goes on, or left something behind.
	const speaks =
		facts !== null &&
		(facts.run === null || unreadable || current || facts.worktrees.length > 0 || facts.branches.length > 0);
	const { busy, ...agents } = agentsOf(run, seen, now, tight);
	if (!speaks) return busy ? { run: null, note: null, agents, work: [] } : null;
	const cannot: Row = {
		key: "run",
		icon: "stopped",
		name: "Can't read the run",
		value: "",
		tone: "muted",
		title: "Can't read the run",
	};
	const { row, note } = run === null ? { row: cannot, note: null } : runRow(facts, run, now, tight);
	return { run: row, note, agents, work: workOf(facts, run, current, tight) };
}
