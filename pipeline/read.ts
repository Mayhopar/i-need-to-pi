// What the server makes of what it read on the machine: a run's state file, git's list of worktrees and its branches.
// Pure. The state file is the pipeline's, not ours: it is read as input, and a field missing or of another type than
// expected makes that fact absent, never a throw.

import {
	type Branch,
	LEASE_SECONDS,
	LIST_MAX,
	NAME_MAX,
	QUIET_SECONDS,
	REASON_MAX,
	REF_MAX,
	type Run,
	TASKS_MAX,
	type Task,
	type Worker,
	type Worktree,
} from "./facts.ts";

type Fields = { readonly [name: string]: unknown };

const fields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** `value` as a text of at most `max` characters; null for anything else, and for an empty one. */
const text = (value: unknown, max: number): string | null =>
	typeof value === "string" && value !== "" ? value.slice(0, max) : null;

/** A time the pipeline wrote (seconds since the epoch) in milliseconds; null for anything else. */
const time = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : null;

const positive = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

const count = (value: unknown): number =>
	typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;

/** The worker a record of the state file (a task, the summary) names: its thread, its attempt's start, its last sign. */
function workerOf(record: Fields): Worker {
	return {
		name: text(record.thread_id, NAME_MAX),
		startedAt: time(record.attempt_started_at),
		lastActivityAt: time(record.last_activity),
		nudged: fields(record.watchdog) && record.watchdog.nudged === true,
	};
}

function taskOf(record: Fields): Task | undefined {
	const id = text(record.id, NAME_MAX);
	if (id === null) return undefined;
	const status = text(record.status, 40) ?? "unknown";
	return {
		id,
		status,
		attempt: count(record.attempt),
		reason: text(record.reason, REASON_MAX),
		// The pipeline pins a builder's commit and prepares the review's checkout, saves, and only then runs its checks.
		handedIn:
			status === "building" && text(record.commit, 100) !== null && text(record.review_worktree, 4096) !== null,
		worker: status === "building" || status === "reviewing" ? workerOf(record) : null,
	};
}

/**
 * Run `id` from its state file's text `json`, changed last at `changedAt` (ms), its task list written or not
 * (`planned`); null where the text is no state file.
 */
export function runOf(id: string, json: string, changedAt: number, planned: boolean): Run | null {
	let state: unknown;
	try {
		state = JSON.parse(json);
	} catch {
		return null;
	}
	if (!fields(state)) return null;
	const status = text(state.status, 40);
	if (status === null) return null;
	const limits = fields(state.settings) && fields(state.settings.limits) ? state.settings.limits : {};
	const ticks = positive(limits.lease_ttl_ticks);
	const tick = positive(limits.tick_seconds);
	const stall = positive(limits.permission_stall_minutes);
	const records = Array.isArray(state.tasks) ? state.tasks.filter(fields) : [];
	const tasks = records.flatMap((record) => taskOf(record) ?? []);
	const createdAt = time(state.created_at);
	const summary = fields(state.summary) && state.summary.status === "running" ? workerOf(state.summary) : null;
	return {
		id: id.slice(0, NAME_MAX),
		status,
		reason: text(state.reason, REASON_MAX),
		createdAt,
		changedAt,
		planned,
		leaseSeconds: ticks !== null && tick !== null ? ticks * tick : LEASE_SECONDS,
		quietSeconds: stall !== null ? (stall * 60) / 2 : QUIET_SECONDS,
		branch: text(state.integration_branch, REF_MAX),
		planner:
			status === "clarifying"
				? {
						name: text(state.clarify_thread_id, NAME_MAX),
						startedAt: time(state.control_started_at) ?? createdAt,
						lastActivityAt: null,
						nudged: false,
					}
				: null,
		summary: status === "summarizing" ? summary : null,
		tasks: tasks.slice(0, TASKS_MAX),
		tasksCut: tasks.length > TASKS_MAX,
	};
}

/** Whether a checkout's `.pipeline/project.json` text binds it to Pi. */
export function boundToPi(json: string): boolean {
	try {
		const project: unknown = JSON.parse(json);
		return fields(project) && project.project_id === "roam";
	} catch {
		return false;
	}
}

/**
 * Of the run folders `entries` (their names and when each last changed), the few to look into for the newest state
 * file, the most recently changed first: a folder changes whenever its state file is replaced.
 */
export function newestRuns(
	entries: readonly { readonly name: string; readonly mtimeMs: number }[],
	most = 3,
): readonly string[] {
	return [...entries]
		.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? 1 : -1))
		.slice(0, most)
		.map((entry) => entry.name);
}

/** What `git worktree list --porcelain` says: the main checkout's folder, and the pipeline's worktrees. */
export type Worktrees = { readonly main: string | null; readonly rows: Worktree[]; readonly cut: boolean };

/**
 * `git worktree list --porcelain`'s output read: the first entry is the main checkout; of the others, those in a
 * `worktrees` folder of one of the runs `runs` (a run's folder name) are the pipeline's.
 */
export function worktreesOf(porcelain: string, runs: ReadonlySet<string>): Worktrees {
	const rows: Worktree[] = [];
	let main: string | null = null;
	let first = true;
	for (const block of porcelain.split(/\n\s*\n/)) {
		let path: string | undefined;
		let commit = "";
		let branch: string | null = null;
		for (const line of block.split("\n")) {
			if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
			else if (line.startsWith("HEAD ")) commit = line.slice("HEAD ".length).trim();
			else if (line.startsWith("branch ")) branch = line.slice("branch ".length).replace(/^refs\/heads\//, "");
		}
		if (path === undefined) continue;
		if (first) {
			main = path;
			first = false;
			continue;
		}
		const found = /(?:^|\/)([^/]+)\/worktrees\/([^/]+)\/?$/.exec(path);
		const run = found?.[1];
		const name = found?.[2];
		if (run === undefined || name === undefined || !runs.has(run)) continue;
		rows.push({
			name: name.slice(0, REF_MAX),
			run: run.slice(0, NAME_MAX),
			commit: commit.slice(0, 64),
			branch: branch === null ? null : branch.slice(0, REF_MAX),
		});
	}
	return { main, rows: rows.slice(0, LIST_MAX), cut: rows.length > LIST_MAX };
}

/** The prefix of the pipeline's branches. */
export const BRANCHES = "pipeline/";

/** The pipeline's branches with commits the current branch lacks. */
export type Branches = { readonly rows: Branch[]; readonly cut: boolean };

/**
 * The branches of lines `name<tab>ahead behind` (git's `%(refname:short)%09%(ahead-behind:HEAD)`): the pipeline's
 * with at least one commit ahead.
 */
export function branchesOf(output: string): Branches {
	const rows: Branch[] = [];
	for (const line of output.split("\n")) {
		const [name, counts] = line.split("\t");
		if (name === undefined || counts === undefined || !name.startsWith(BRANCHES)) continue;
		const ahead = Number.parseInt(counts.trim().split(/\s+/)[0] ?? "", 10);
		if (!Number.isInteger(ahead) || ahead <= 0) continue;
		rows.push({ name: name.slice(0, REF_MAX), run: name.slice(BRANCHES.length, BRANCHES.length + NAME_MAX), ahead });
	}
	return { rows: rows.slice(0, LIST_MAX), cut: rows.length > LIST_MAX };
}

/** The pipeline's branch names of lines of names (git's `%(refname:short)`), at most `most`. */
export function branchNames(
	output: string,
	most: number,
): { readonly names: readonly string[]; readonly cut: boolean } {
	const names = output
		.split("\n")
		.map((line) => line.trim())
		.filter((name) => name.startsWith(BRANCHES));
	return { names: names.slice(0, most), cut: names.length > most };
}
