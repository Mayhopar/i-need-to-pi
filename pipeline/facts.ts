// What the server reads of a checkout's pipeline and answers the page: the newest run, the pipeline's worktrees and
// its unmerged branches. Plain types and bounds, free of Pi: own.ts says the same as schemas, read.ts makes these
// from what is on the machine, words.ts says them.

/** The most tasks an answer carries, and the most worktrees and branches; a longer list is cut and says so. */
export const TASKS_MAX = 200;
export const LIST_MAX = 100;
/** The longest name (a run, a task, a worker, a folder) and reason an answer carries. */
export const NAME_MAX = 200;
export const REF_MAX = 300;
export const REASON_MAX = 300;
/** A state file larger than this is not read. */
export const STATE_MAX_BYTES = 8 * 1024 * 1024;

/** The run's defaults where its own settings say nothing: two ticks of a minute, and half of ten minutes. */
export const LEASE_SECONDS = 120;
export const QUIET_SECONDS = 300;

/** A worker the run counts on now. Times are milliseconds since the epoch, on the machine's clock. */
export type Worker = {
	/** Its subagent's name (the run's `thread_id`); null: asked for and not named yet. */
	readonly name: string | null;
	/** When its attempt began. */
	readonly startedAt: number | null;
	/** When the run last saw a sign of life from it: written at a tick only. */
	readonly lastActivityAt: number | null;
	/** The pipeline has asked it for a sign of life (its watchdog's one nudge per worker). */
	readonly nudged: boolean;
};

/** One task of the run. */
export type Task = {
	readonly id: string;
	/** The pipeline's word: pending, building, reviewing, accepted, blocked, failed. */
	readonly status: string;
	readonly attempt: number;
	readonly reason: string | null;
	/** Built and handed in: still `building`, but the pipeline has its commit and checks it before the review. */
	readonly handedIn: boolean;
	/** Its worker while it is building or reviewing. */
	readonly worker: Worker | null;
};

/** The newest run of a checkout. */
export type Run = {
	readonly id: string;
	/** The pipeline's word: clarifying, running, summarizing, completed, blocked, failed, stopped, quarantined. */
	readonly status: string;
	readonly reason: string | null;
	readonly createdAt: number | null;
	/** When its state file last changed: its last tick while it is live. */
	readonly changedAt: number;
	/** Its task list is written (`tasks.json`): a `clarifying` run is planned, not planning. */
	readonly planned: boolean;
	/** How long a tick may be late (its lease), and after how long without a sign a worker is quiet. */
	readonly leaseSeconds: number;
	readonly quietSeconds: number;
	/** Its branch (`pipeline/<run>`). */
	readonly branch: string | null;
	/** The planner while the run is `clarifying`; the summary's worker while it is `summarizing`. */
	readonly planner: Worker | null;
	readonly summary: Worker | null;
	readonly tasks: Task[];
	readonly tasksCut: boolean;
};

/** One of the pipeline's worktrees: its folder's name, the run it belongs to, its commit and its branch if it has one. */
export type Worktree = {
	readonly name: string;
	readonly run: string;
	readonly commit: string;
	readonly branch: string | null;
};

/** A `pipeline/<run>` branch holding `ahead` commits the checkout's current branch lacks (always more than none). */
export type Branch = { readonly name: string; readonly run: string; readonly ahead: number };

/** A checkout with pipeline runs. */
export type Pipeline = {
	readonly kind: "pipeline";
	/** The machine's clock at the read. */
	readonly now: number;
	/** The checkout is bound to Pi: its runs tick only while a chat's agent watches them. */
	readonly roam: boolean;
	/** The newest run; null: its state file can't be read or isn't what is expected. */
	readonly run: Run | null;
	readonly worktrees: Worktree[];
	readonly worktreesCut: boolean;
	readonly branches: Branch[];
	readonly branchesCut: boolean;
};

/** What a read answers: nothing (no repository, no git, no pipeline runs), or the checkout's pipeline. */
export type Status = { readonly kind: "none" } | Pipeline;
