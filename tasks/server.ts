// Keeps the board: one row per task in Pi's store on the server, shown live to the owners' pages and changed by them
// and by the agents' tools (through each session's worker). Starts a task's session for a person: a new session in
// Pi, the task its first message; a start that failed half way is taken up again by the next (the message sent
// again, a removed session replaced). Keeps when a task is planned, which only a person says. Also serves the agent
// tools' switches.

import {
	allow,
	bool,
	type Ctx,
	constant,
	defineFacet,
	forbidden,
	type Host,
	invalid,
	json,
	num,
	type PiRoamPrincipal,
	query,
	reportError,
	type Static,
	sessionOf,
	str,
	until,
	uuidv7,
	Workspace,
	WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ModelChoice, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	changed,
	firstMessage,
	newCard,
	ordered,
	type SessionStanding,
	samePlan,
	sessionName,
	startStep,
	TASKS_MAX,
	taskOf,
} from "./cards.ts";
import { Board, type Card, type Plan, type Task, type TaskId } from "./contract.ts";
import { BoardStore, type Link, type PlanRow, Stored } from "./own.server.ts";
import { TASKS_SWITCHES, TasksToolsKind } from "./own.ts";
import { tasksPlugin } from "./plugin.ts";

const Rows = tasksPlugin.table("tasks", {
	version: 1,
	columns: { id: str(), at: num(), card: json(Stored, { version: 1 }) },
	key: ["id"],
});

/**
 * The session a task started: at most one per task; `sent` once the session got the task as its first message.
 */
const Links = tasksPlugin.table("sessions", {
	version: 1,
	// A column carries no bounds: the id's brand alone.
	columns: { task: str<TaskId>(), session: WorkspaceId, at: num(), sent: bool() },
	key: ["task"],
});

/**
 * When a task is planned: a row while it is. A table of its own, so the tasks' rows stay as they were before there
 * were plans, and code from before reads them still.
 */
const Plans = tasksPlugin.table("plans", {
	version: 1,
	columns: { task: str<TaskId>(), start: num(), minutes: num() },
	key: ["task"],
});

/** The agent tools' switches, a value per tools thing. */
const TasksSwitches = tasksPlugin.thingValue(TasksToolsKind, "switches", switchesValue(TASKS_SWITCHES));

const noTitle = () => invalid("args", "tasks: a task needs a title");
const noTask = (task: string) =>
	invalid("args", `tasks: no task ${task} on the board (it may have been deleted): list the tasks for their ids`);
const hasSession = () => invalid("args", "tasks: this task has started its session already");
const archivedSession = () =>
	invalid(
		"args",
		"tasks: this task's session is archived: restore it from the Archive to go on with it, or remove it there to start a new one",
	);

/** A stored row's task. */
const read = (stored: Static<typeof Stored>): Task => taskOf(stored) as Task;

/**
 * `task` with the session it started, where it did, and whether that still waits for its first message; and with its
 * plan, where it has one.
 */
const cardOf = (task: Task, link: Pick<Link, "session" | "sent"> | undefined, plan: Plan | undefined): Card => ({
	...task,
	...(link === undefined ? {} : { session: link.session, ...(link.sent ? {} : { unsent: true }) }),
	...(plan === undefined ? {} : { plan: { start: plan.start, minutes: plan.minutes } }),
});

/** The cards of `tasks`, each with its session from `links` and its plan from `plans`, in the order they were made. */
function cardsOf(tasks: readonly Task[], links: readonly Link[], plans: readonly PlanRow[]): Card[] {
	const linkOf = new Map(links.map((link) => [link.task, link]));
	const planOf = new Map(plans.map((plan) => [plan.task, plan]));
	return ordered(tasks.map((task) => cardOf(task, linkOf.get(task.id), planOf.get(task.id))));
}

/** Refuses a call that names a plan (`null` too: it clears one) from anyone but a person. */
function peoplePlan(args: { readonly plan?: Plan | null | undefined }, ctx: Ctx<PiRoamPrincipal>): void {
	if (args.plan !== undefined && ctx.principal?.kind !== "person")
		throw forbidden("tasks: only a person plans a task");
}

/** How `session` stands in Pi, as the onboarding plugin asks for its own: a removed one is left out of the answer. */
async function standingOf(session: WorkspaceId | undefined, ctx: Ctx<PiRoamPrincipal>): Promise<SessionStanding> {
	if (session === undefined) return "none";
	const [state] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [session] }, ctx);
	return state === undefined ? "removed" : state.archived ? "archived" : "live";
}

/** How long a start waits for the providers' models before it goes by those it has. */
const OFFERS_WAIT_MS = 10_000;

/**
 * The model a new session in `pi` starts with, as Coding's start screen picks it: the session defaults' (`undefined`:
 * the make takes it from them itself), else the first model the nearest provider offers, at the medium level (the
 * offers read as the server, through `host`). Refused with none: a session with no model could only fail its first
 * run.
 */
async function startModel(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	pi: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ModelChoice | undefined> {
	if ((await nearestDefaults(pi, ctx)).model !== null) return undefined;
	const rows = await host.root(async (root) => {
		const models = await root.get(SessionModels, { workspace: pi, agents: "new" });
		// The offers are complete once every provider's models are in: waited for, but not for long.
		const soon = withAbortSignal(AbortSignal.timeout(OFFERS_WAIT_MS), root);
		await until(models.complete, (complete) => complete === true, soon).catch(() => undefined);
		const offered = withTicks(models, "worker");
		return offered === undefined ? [] : offered.list({}, root);
	}, ctx);
	const row = rows.findLast((each) => each.models.length > 0);
	const first = row?.models[0];
	if (row === undefined || first === undefined)
		throw invalid("args", "tasks: no model to start a session with: sign in to a model provider first");
	return { provider: row.provider, model: first.model, thinking: "medium" };
}

export default defineFacet((host) => {
	serveToolSwitches(host, TasksToolsKind, TASKS_SWITCHES, TasksSwitches);
	host.serve(BoardStore, (_params, self) => {
		const rows = self.table(Rows);
		const links = self.table(Links);
		const plans = self.table(Plans);
		return {
			cards: self.queries(
				rows,
				{ reads: ["card"], map: ({ card }) => ({ card }) },
				{ all: (_args: object) => query(Rows) },
			),
			links: self.queries(
				links,
				{ reads: ["task", "session", "sent"], map: ({ task, session, sent }) => ({ task, session, sent }) },
				{ all: (_args: object) => query(Links) },
			),
			plans: self.queries(
				plans,
				{
					reads: ["task", "start", "minutes"],
					map: ({ task, start, minutes }) => ({ task, start, minutes }),
				},
				{ all: (_args: object) => query(Plans) },
			),
			list: (_args, ctx) =>
				self.tx(async (tx) => {
					const tasks: Task[] = [];
					for await (const { card } of tx.rows(rows, query(Rows))) tasks.push(read(card));
					const linked: Link[] = [];
					for await (const link of tx.rows(links, query(Links))) linked.push(link);
					const planned: PlanRow[] = [];
					for await (const plan of tx.rows(plans, query(Plans))) planned.push(plan);
					return cardsOf(tasks, linked, planned);
				}, ctx),
			get: ({ task }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					return cardOf(read(row.card), await tx.get(links, { task }), await tx.get(plans, { task }));
				}, ctx),
			add: ({ plan, ...input }, ctx) =>
				self.tx(async (tx) => {
					const card = newCard(input, uuidv7() as TaskId, Date.now());
					if (card === null) throw noTitle();
					let count = 0;
					for await (const _row of tx.rows(rows, query(Rows))) count += 1;
					if (count >= TASKS_MAX)
						throw invalid("args", `tasks: the board is full (${TASKS_MAX} tasks): delete some first`);
					tx.put(rows, { id: card.id, at: card.createdAt, card });
					if (plan !== undefined) tx.put(plans, { task: card.id, ...plan });
					return cardOf(card, undefined, plan);
				}, ctx),
			change: ({ task, plan, ...change }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					const card = changed(read(row.card), change);
					if (card === null) throw noTitle();
					// A plan alone is no change of the row, whose every write tells who follows the board.
					if (Object.keys(change).length > 0) tx.put(rows, { id: card.id, at: card.createdAt, card });
					const kept = await tx.get(plans, { task });
					if (plan === null) {
						if (kept !== undefined) tx.delete(plans, { task });
					} else if (plan !== undefined && !samePlan(kept, plan)) tx.put(plans, { task, ...plan });
					return cardOf(card, await tx.get(links, { task }), plan === undefined ? kept : (plan ?? undefined));
				}, ctx),
			remove: ({ task }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { id: task })) === undefined) throw noTask(task);
					tx.delete(rows, { id: task });
					tx.delete(links, { task });
					tx.delete(plans, { task });
					return null;
				}, ctx),
			link: ({ task, session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					if ((await tx.get(links, { task })) !== undefined) throw hasSession();
					const before = read(row.card);
					const card = changed(before, { column: "in-progress" }) ?? before;
					tx.put(rows, { id: card.id, at: card.createdAt, card });
					tx.put(links, { task, session, at: Date.now(), sent: false });
					return cardOf(card, { session, sent: false }, await tx.get(plans, { task }));
				}, ctx),
			sent: ({ task, session }, ctx) =>
				self.tx(async (tx) => {
					const link = await tx.get(links, { task });
					if (link?.session === session) tx.put(links, { ...link, sent: true });
					return null;
				}, ctx),
			unlink: ({ task, session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(links, { task }))?.session === session) tx.delete(links, { task });
					return null;
				}, ctx),
		};
	});
	/** The tasks whose session is being started now: a second Start meanwhile makes no second session. */
	const starting = new Set<TaskId>();
	host.serve(
		Board,
		(_params, _principal, _admitted, self) => {
			const store = self.get(BoardStore, {});
			const runtime = self.registry(ServerRuntime);
			const found = self.liveQuery(store.cards.all, {}, { first: TASKS_MAX });
			const linked = self.liveQuery(store.links.all, {}, { first: TASKS_MAX });
			const planned = self.liveQuery(store.plans.all, {}, { first: TASKS_MAX });
			return {
				cards: self.derive([found, linked, planned], ([{ rows }, { rows: links }, { rows: plans }]) =>
					cardsOf(
						rows.map(({ card }) => read(card)),
						links,
						plans,
					),
				),
				list: (args, ctx) => store.list(args, ctx),
				add: async (args, ctx) => {
					peoplePlan(args, ctx);
					return store.add(args, ctx);
				},
				move: (args, ctx) => store.change(args, ctx),
				update: async (args, ctx) => {
					peoplePlan(args, ctx);
					return store.change(args, ctx);
				},
				remove: (args, ctx) => store.remove(args, ctx),
				standing: async ({ task }, ctx) => standingOf((await store.get({ task }, ctx)).session, ctx),
				start: async ({ task }, ctx) => {
					const principal = ctx.principal;
					if (principal?.kind !== "person") throw forbidden("tasks: only a person starts a session from a task");
					if (starting.has(task)) throw invalid("args", "tasks: this task's session is being started");
					starting.add(task);
					try {
						const card = await store.get({ task }, ctx);
						const step = startStep({ session: await standingOf(card.session, ctx), sent: card.unsent !== true });
						if (step === "started") throw hasSession();
						if (step === "archived") throw archivedSession();
						const { host } = runtime.value;
						let session = card.session;
						if (step === "make" || session === undefined) {
							// Its session was removed: the link names nothing any more.
							if (session !== undefined) await store.unlink({ task, session }, ctx);
							// A session in Pi, made by the person as Pi's own first run makes one (the onboarding plugin); what
							// its make leaves out (where it works, its model where the defaults name one) comes from the session
							// defaults.
							const things = await ctx.get(Things, {});
							const pi = await things.pi({}, ctx);
							const model = await startModel(host, pi, ctx);
							const made = await makeWorkspace(
								things,
								SessionWorkspace,
								{
									workspace: pi,
									name: sessionName(card.title),
									input: model === undefined ? {} : { model },
									by: { kind: "person", person: principal.person },
								},
								ctx,
							);
							session = made.workspace;
							try {
								await store.link({ task, session }, ctx);
							} catch (error) {
								// No card names it (the task went, or got a session meanwhile): put away, not left in the rail.
								await archiveOrphan(host, pi, session, ctx);
								throw error;
							}
						}
						// The first message, by the person: delivered as the server, which alone the session's control admits
						// (as a widget's send is). Its id is the task's and the session's, so sending it again (a Start after
						// a send that failed, or one that arrived without its answer) is the same message, taken once.
						const to = session;
						await host.root(
							async (root) =>
								(await root.get(SessionControl, { session: sessionOf(to) })).send(
									{
										text: firstMessage(card),
										author: { kind: "person", person: principal.person, name: principal.name },
										requestId: `task:${task}`,
									},
									root,
								),
							ctx,
						);
						await store.sent({ task, session }, ctx);
						return store.get({ task }, ctx);
					} finally {
						starting.delete(task);
					}
				},
			};
		},
		{
			// The owners' pages, and any session's worker: the agents' tools call the board through it.
			admit: (params, principal, self) =>
				principal.kind === "worker" ? constant(allow({})) : admitOwner(params, principal, self),
		},
	);
});

/** Archives session `session`, right below `pi`, as the server; a failure is reported, never thrown over the start's. */
async function archiveOrphan(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	pi: WorkspaceId,
	session: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	try {
		await host.root(async (root) => {
			const move = withTicks(await root.get(Workspace, { workspace: pi }), "move");
			await move?.archiveWorkspace({ workspace: session, archived: true }, root);
		}, ctx);
	} catch (error) {
		reportError("tasks: a session made for a task it could not be linked to was not archived", error, ctx);
	}
}
