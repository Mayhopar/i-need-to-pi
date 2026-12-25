// The pipeline of a session's checkout, read on its machine for whoever is present in the session and may use that
// machine (as the session's Changes are): the run folders' newest state file, the pipeline's worktrees and its
// unmerged branches, each read anew at each call. Nothing is written, and the pipeline's own commands are not run.
// Git runs as Pi's own reviews run it: the program itself, no optional locks (the agents' own git never waits on a
// read), no prompts, no pager, a time limit, its output bounded.

import {
	type Admission,
	type AdmitSelf,
	allow,
	appendedPath,
	type Context,
	type Ctx,
	defineFacet,
	deny,
	type FolderPath,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	type Watchable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, type ExecutionEnv, givesTo, placedFolder, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders, outsideFolders, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { LIST_MAX, type Pipeline, type Run, STATE_MAX_BYTES, type Status } from "./facts.ts";
import { PipelineStatus } from "./own.ts";
import { BRANCHES, type Branches, boundToPi, branchesOf, branchNames, newestRuns, runOf, worktreesOf } from "./read.ts";

/** How long one git command may run, and the most it may print. */
const GIT_TIMEOUT_MS = 15_000;
const GIT_OUTPUT_MAX = 2 * 1024 * 1024;

/** Nothing waits on a person, nothing reads the system's configuration. */
const GIT_ENV: Record<string, string> = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};

const GIT = [
	"git",
	"--no-optional-locks",
	"-c",
	"core.fsmonitor=false",
	"-c",
	"core.pager=cat",
	"-c",
	"color.ui=false",
];

/** Where git has no `ahead-behind`: the most branches counted one by one, and how many at once. */
const COUNTED_MAX = 30;
const COUNTED_AT_ONCE = 6;

const NONE: Status = { kind: "none" };

/** A program's exit code and what it printed; none where it could not run (no such program, too slow, too much). */
type Ran = { readonly code: number; readonly out: string } | undefined;

/** Runs `argv` in `cwd` without a shell, its stdout kept to a bound. A cancelled call rejects; nothing else does. */
async function run(env: ExecutionEnv, argv: readonly string[], cwd: string, context: Context): Promise<Ran> {
	const bounded = withCancel(context);
	let out = "";
	let over = false;
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: GIT_TIMEOUT_MS,
			env: GIT_ENV,
			onOutput: (text, _context, info) => {
				if (info.stream !== "stdout" || over) return;
				out += text;
				if (out.length > GIT_OUTPUT_MAX) {
					over = true;
					bounded.cancel(new Error("pipeline: output bound reached"));
				}
			},
		},
		bounded.context,
	);
	context.abortSignal?.throwIfAborted();
	return result.ok && !over ? { code: result.value.exitCode, out } : undefined;
}

const git = (env: ExecutionEnv, args: readonly string[], cwd: string, context: Context): Promise<Ran> =>
	run(env, [...GIT, ...args], cwd, context);

/** The machine's clock (ms), by its own `date`; the server's where that says nothing. */
async function clock(env: ExecutionEnv, cwd: string, context: Context): Promise<number> {
	const seconds = Number.parseInt((await run(env, ["date", "+%s"], cwd, context))?.out.trim() ?? "", 10);
	return Number.isInteger(seconds) && seconds > 0 ? seconds * 1000 : Date.now();
}

/** The pipeline's branches of checkout `root` with commits its current branch lacks. */
async function branches(env: ExecutionEnv, root: string, context: Context): Promise<Branches> {
	const refs = `refs/heads/${BRANCHES}`;
	const counted = await git(
		env,
		["for-each-ref", "--format=%(refname:short)%09%(ahead-behind:HEAD)", refs],
		root,
		context,
	);
	if (counted?.code === 0) return branchesOf(counted.out);
	// An older git has no `ahead-behind`: the unmerged ones by name, each counted by itself.
	const listed = await git(
		env,
		["for-each-ref", "--no-merged", "HEAD", "--format=%(refname:short)", refs],
		root,
		context,
	);
	if (listed?.code !== 0) return { rows: [], cut: false };
	const { names, cut } = branchNames(listed.out, Math.min(COUNTED_MAX, LIST_MAX));
	const lines: string[] = [];
	for (let at = 0; at < names.length; at += COUNTED_AT_ONCE)
		lines.push(
			...(await Promise.all(
				names.slice(at, at + COUNTED_AT_ONCE).map(async (name) => {
					const count = await git(env, ["rev-list", "--count", `HEAD..${name}`, "--"], root, context);
					return `${name}\t${count?.code === 0 ? count.out.trim() : "0"} 0`;
				}),
			)),
		);
	return { rows: branchesOf(lines.join("\n")).rows, cut };
}

/** A state file as it was read last: kept while the file stays as it is, so a tick's 500 KB are parsed once. */
type Kept = { readonly path: string; readonly mtimeMs: number; readonly size: number; readonly json: string };

/** What a read keeps between calls. */
type Memory = { kept: Kept | undefined };

/**
 * The newest run of the runs folder `runs` (its run folders `names` with when each changed): the one whose state file
 * changed last among the folders changed last. Null: none has a state file that can be read.
 */
async function newestRun(
	env: ExecutionEnv,
	runs: string,
	entries: readonly { readonly name: string; readonly mtimeMs: number }[],
	memory: Memory,
	context: Context,
): Promise<Run | null> {
	const found = await Promise.all(
		newestRuns(entries).map(async (name) => {
			const folder = appendedPath(runs, name);
			const path = folder === undefined ? undefined : appendedPath(folder, "state.json");
			if (folder === undefined || path === undefined) return undefined;
			const info = await env.fileInfo(path, context);
			return info.ok && info.value.kind === "file" ? { name, folder, path, info: info.value } : undefined;
		}),
	);
	const [newest] = found.flatMap((each) => each ?? []).sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
	if (newest === undefined || newest.info.size > STATE_MAX_BYTES) return null;
	const { path, info } = newest;
	const tasks = appendedPath(newest.folder, "tasks.json");
	const [planned, json] = await Promise.all([
		tasks === undefined ? undefined : env.exists(tasks, context),
		memory.kept?.path === path && memory.kept.mtimeMs === info.mtimeMs && memory.kept.size === info.size
			? memory.kept.json
			: env.readTextFile(path, context).then((text) => (text.ok ? text.value : undefined)),
	]);
	if (json === undefined) return null;
	memory.kept = { path, mtimeMs: info.mtimeMs, size: info.size, json };
	return runOf(newest.name, json, info.mtimeMs, planned?.ok === true && planned.value);
}

/**
 * The pipeline of the checkout holding `folder` on `env`: nothing where the folder is in no repository, git is missing
 * or the checkout has no pipeline runs. `within`: the folders a caller with Read alone reaches, the checkout refused
 * outside them.
 */
async function statusOf(
	env: ExecutionEnv,
	folder: FolderPath,
	within: readonly string[] | undefined,
	memory: Memory,
	context: Context,
): Promise<Status> {
	const listed = await git(env, ["worktree", "list", "--porcelain"], folder, context);
	if (listed?.code !== 0) return NONE;
	const main = worktreesOf(listed.out, new Set()).main;
	const placed = main === null ? undefined : await placedFolder(env, main, context);
	if (placed === undefined || !placed.ok) return NONE;
	const root = placed.value;
	if (within !== undefined && !inFolders(within, root)) throw outsideFolders(root);
	const home = appendedPath(root, ".pipeline");
	const runs = home === undefined ? undefined : appendedPath(home, "runs");
	if (home === undefined || runs === undefined) return NONE;
	const folders = await env.listDir(runs, context);
	if (!folders.ok) return NONE;
	// A run's folder; a link to one counts (a state root elsewhere).
	const entries = folders.value.filter((entry) => entry.kind !== "file");
	if (entries.length === 0) return NONE;
	const project = appendedPath(home, "project.json");
	const [run, unmerged, bound, now] = await Promise.all([
		newestRun(env, runs, entries, memory, context),
		branches(env, root, context),
		project === undefined ? undefined : env.readTextFile(project, context),
		clock(env, root, context),
	]);
	const trees = worktreesOf(listed.out, new Set(entries.map((entry) => entry.name)));
	const answer: Pipeline = {
		kind: "pipeline",
		now,
		roam: bound?.ok === true && boundToPi(bound.value),
		run,
		worktrees: trees.rows,
		worktreesCut: trees.cut,
		branches: unmerged.rows,
		branchesCut: unmerged.cut,
	};
	return answer;
}

export default defineFacet((host) => {
	host.serve(
		PipelineStatus,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const memory: Memory = { kept: undefined };
			return {
				read: async ({ at }, ctx: Ctx) => {
					// What the caller reaches there, read before the machine is reached for anything else.
					const reach = await placeReachNow(things, { workspace: session, machine: at.machine }, caller, ctx);
					if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
					const on = await reachMachine(things, keep.value, session, at.machine, ctx).catch((error: unknown) => {
						ctx.abortSignal?.throwIfAborted();
						throw invalid("args", `pipeline: machine ${at.machine} can't be reached: ${String(error)}`);
					});
					if (on === undefined) throw invalid("args", `pipeline: no machine ${at.machine}`);
					// For Read the folder as it resolves, refused outside the session's folders; for Use as given.
					const folder =
						reach.kind === "read" ? await reachablePath(on, reach, session, at.folder, ctx) : at.folder;
					const placed = await placedFolder(on.env, folder, ctx);
					if (!placed.ok) return NONE;
					return statusOf(on.env, placed.value, reach.kind === "read" ? reach.folders : undefined, memory, ctx);
				},
			};
		},
		{ admit: admitPresent },
	);
});

/** The denial of a caller not present in the session (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("pipeline: not present in this session");

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/** The admission of a person or an agent present in session `session`, live: as the session's Changes admit. */
function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
