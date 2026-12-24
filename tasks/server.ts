// Keeps the board: one row per task in Pi's store on the server, shown live to the owners' pages and changed by them
// and by the agents' tools (through each session's worker). Starts a task's session for a person: a new session in
// Pi, the task's title and description its first message. Also serves the agent tools' switches.

import {
	allow,
	arr,
	type Ctx,
	constant,
	defineFacet,
	forbidden,
	type Host,
	invalid,
	json,
	method,
	num,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	sessionOf,
	str,
	until,
	uuidv7,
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
import { changed, firstMessage, newCard, ordered, sessionName, TASKS_MAX } from "./cards.ts";
import { AddArgs, Board, Card, ChangeArgs, TASKS_SWITCHES, Task, TaskId, TasksToolsKind } from "./own.ts";
import { tasksPlugin } from "./plugin.ts";

const Rows = tasksPlugin.table("tasks", {
	version: 1,
	columns: { id: str(), at: num(), card: json(Task, { version: 1 }) },
	key: ["id"],
});

/** The session a task started: at most one per task. */
const Links = tasksPlugin.table("sessions", {
	version: 1,
	// A column carries no bounds: the id's brand alone.
	columns: { task: str<TaskId>(), session: WorkspaceId, at: num() },
	key: ["task"],
});

const Link = obj({ task: TaskId, session: WorkspaceId });

const BoardStore = tasksPlugin.local("store", {
	// 2: the links, `get` and `link`.
	version: 2,
	params: {},
	members: {
		cards: queries(obj({ card: Task }), { all: obj({}) }),
		links: queries(Link, { all: obj({}) }),
		list: method(obj({}), arr(Card)),
		get: method(obj({ task: TaskId }), Card),
		add: method(AddArgs, Card),
		change: method(ChangeArgs, Card),
		remove: method(obj({ task: TaskId })),
		/** Links a task to the session it started and moves it to In progress; refused where it has one. */
		link: method(Link, Card),
	},
});

/** The agent tools' switches, a value per tools thing. */
const TasksSwitches = tasksPlugin.thingValue(TasksToolsKind, "switches", switchesValue(TASKS_SWITCHES));

const noTitle = () => invalid("args", "tasks: a task needs a title");
const noTask = (task: string) =>
	invalid("args", `tasks: no task ${task} on the board (it may have been deleted): list the tasks for their ids`);
const hasSession = () => invalid("args", "tasks: this task has started its session already");

/** `card` with the session it started, where it did. */
const withSession = (card: Task, session: WorkspaceId | undefined): Card =>
	session === undefined ? card : { ...card, session };

/** The cards of `tasks`, each with its session from `links`, in the order they were made. */
function cardsOf(tasks: readonly Task[], links: readonly Static<typeof Link>[]): Card[] {
	const sessions = new Map(links.map(({ task, session }) => [task, session]));
	return ordered(tasks.map((task) => withSession(task, sessions.get(task.id))));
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
		return {
			cards: self.queries(
				rows,
				{ reads: ["card"], map: ({ card }) => ({ card }) },
				{ all: (_args: object) => query(Rows) },
			),
			links: self.queries(
				links,
				{ reads: ["task", "session"], map: ({ task, session }) => ({ task, session }) },
				{ all: (_args: object) => query(Links) },
			),
			list: (_args, ctx) =>
				self.tx(async (tx) => {
					const tasks: Task[] = [];
					for await (const { card } of tx.rows(rows, query(Rows))) tasks.push(card);
					const linked: Static<typeof Link>[] = [];
					for await (const link of tx.rows(links, query(Links))) linked.push(link);
					return cardsOf(tasks, linked);
				}, ctx),
			get: ({ task }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					return withSession(row.card, (await tx.get(links, { task }))?.session);
				}, ctx),
			add: (input, ctx) =>
				self.tx(async (tx) => {
					const card = newCard(input, uuidv7() as TaskId, Date.now());
					if (card === null) throw noTitle();
					let count = 0;
					for await (const _row of tx.rows(rows, query(Rows))) count += 1;
					if (count >= TASKS_MAX)
						throw invalid("args", `tasks: the board is full (${TASKS_MAX} tasks): delete some first`);
					tx.put(rows, { id: card.id, at: card.createdAt, card });
					return card;
				}, ctx),
			change: ({ task, ...change }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					const card = changed(row.card, change);
					if (card === null) throw noTitle();
					tx.put(rows, { id: card.id, at: card.createdAt, card });
					return withSession(card, (await tx.get(links, { task }))?.session);
				}, ctx),
			remove: ({ task }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { id: task })) === undefined) throw noTask(task);
					tx.delete(rows, { id: task });
					tx.delete(links, { task });
					return null;
				}, ctx),
			link: ({ task, session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id: task });
					if (row === undefined) throw noTask(task);
					if ((await tx.get(links, { task })) !== undefined) throw hasSession();
					const card = changed(row.card, { column: "in-progress" }) ?? row.card;
					tx.put(rows, { id: card.id, at: card.createdAt, card });
					tx.put(links, { task, session, at: Date.now() });
					return withSession(card, session);
				}, ctx),
		};
	});
	/** The tasks whose session is being made now: a second Start meanwhile makes no second session. */
	const starting = new Set<TaskId>();
	host.serve(
		Board,
		(_params, _principal, _admitted, self) => {
			const store = self.get(BoardStore, {});
			const runtime = self.registry(ServerRuntime);
			const found = self.liveQuery(store.cards.all, {}, { first: TASKS_MAX });
			const linked = self.liveQuery(store.links.all, {}, { first: TASKS_MAX });
			return {
				cards: self.derive([found, linked], ([{ rows }, { rows: links }]) =>
					cardsOf(
						rows.map(({ card }) => card),
						links,
					),
				),
				list: (args, ctx) => store.list(args, ctx),
				add: (args, ctx) => store.add(args, ctx),
				move: (args, ctx) => store.change(args, ctx),
				update: (args, ctx) => store.change(args, ctx),
				remove: (args, ctx) => store.remove(args, ctx),
				start: async ({ task }, ctx) => {
					const principal = ctx.principal;
					if (principal?.kind !== "person") throw forbidden("tasks: only a person starts a session from a task");
					if (starting.has(task)) throw hasSession();
					starting.add(task);
					try {
						const card = await store.get({ task }, ctx);
						if (card.session !== undefined) throw hasSession();
						// A session in Pi, made by the person as Pi's own first run makes one (the onboarding plugin); what its
						// make leaves out (where it works, its model where the defaults name one) comes from the session defaults.
						const things = await ctx.get(Things, {});
						const pi = await things.pi({}, ctx);
						const model = await startModel(runtime.value.host, pi, ctx);
						const { workspace } = await makeWorkspace(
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
						const started = await store.link({ task, session: workspace }, ctx);
						// The first message, by the person: delivered as the server, which alone the session's control admits
						// (as a widget's send is). The task's id makes a retry the same message.
						await runtime.value.host.root(
							async (root) =>
								(await root.get(SessionControl, { session: sessionOf(workspace) })).send(
									{
										text: firstMessage(card),
										author: { kind: "person", person: principal.person, name: principal.name },
										requestId: `task:${task}`,
									},
									root,
								),
							ctx,
						);
						return started;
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
