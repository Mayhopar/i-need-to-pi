// What the plugin offers the bundle's other plugins, and its own facets share: a task as it goes over the wire, when
// it is planned, the board that pages and agents' workers hold, and the drag type of its cards. Data only: every
// facet can load it.

import {
	arr,
	type Brand,
	bool,
	int,
	method,
	nullable,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	COLUMNS,
	DESCRIPTION_MAX,
	PLAN_MINUTES_MAX,
	PLAN_MINUTES_MIN,
	PLAN_START_MAX,
	PLAN_START_MIN,
	PRIORITIES,
	TITLE_MAX,
} from "./cards.ts";
import { tasksPlugin } from "./plugin.ts";

/** A task's id: made by the server when the task is added. */
export type TaskId = Brand<string, "local.tasks.task">;
export const TaskId = str<TaskId>({ min: 1, max: 200 });

export const Column = oneOf(...COLUMNS);
export const Priority = oneOf(...PRIORITIES);

const TASK = {
	id: TaskId,
	title: str(),
	description: str(),
	priority: Priority,
	column: Column,
	createdAt: num(),
};

/** A task as the board reads its stored row (cards.ts's `Task`, its id branded). */
export const Task = obj(TASK);
export type Task = Static<typeof Task>;

/** When a task is planned: its start (epoch milliseconds) and how long it takes (whole minutes). */
export const Plan = obj({
	start: int({ min: PLAN_START_MIN, max: PLAN_START_MAX }),
	minutes: int({ min: PLAN_MINUTES_MIN, max: PLAN_MINUTES_MAX }),
});
export type Plan = Static<typeof Plan>;

/** The board's pane beside a session, by its id: on a page without it, Tasks is off. */
export const TASKS_PANE = tasksPlugin.id("pane");

/** The drag type a card of the board carries; its data is the task's id. */
export const TASK_DRAG = "application/x-local.tasks.task";

/**
 * A task as the board shows it: its row, the session it started once it did (the session's workspace), `unsent`
 * while that session has not got its first message (Start sends it again), and its plan while it has one.
 */
export const Card = obj({ ...TASK, session: opt(WorkspaceId), unsent: opt(bool()), plan: opt(Plan) });
export type Card = Static<typeof Card>;

/** How a task's session stands in Pi (cards.ts's `SessionStanding`). */
export const Standing = oneOf("none", "live", "archived", "removed");

/** A task's texts as a call takes them. */
const Title = str({ min: 1, max: TITLE_MAX });
const Description = str({ max: DESCRIPTION_MAX });

/** The fields of a new task, as anyone gives them: a title, and what else differs from a plain one in the backlog. */
export const NEW_TASK = {
	title: Title,
	description: opt(Description),
	priority: opt(Priority),
	column: opt(Column),
};
/** What the board's `add` takes. */
export const NewTask = obj({ ...NEW_TASK, plan: opt(Plan) });

/** The fields of a change, as anyone gives them: the task, and only what is to change. */
export const TASK_CHANGE = {
	task: TaskId,
	title: opt(Title),
	description: opt(Description),
	priority: opt(Priority),
};
/** What the board's `update` takes; `plan: null` clears the task's plan. */
export const TaskChange = obj({ ...TASK_CHANGE, column: opt(Column), plan: opt(nullable(Plan)) });

/**
 * This Pi's one board, for its owners' pages and for every session's worker (the agents' tools). `cards` is followed:
 * a holder sees each change when it commits. A change names what it changes and nothing else.
 */
export const Board = tasksPlugin.remote("board", {
	// 2: `start`, `standing`, a card's `session` and `unsent`, a column in `update`. 3: a card's `plan`.
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { cards: arr(Card) },
	methods: {
		/** Every task, in the order they were made. */
		list: method(obj({}), arr(Card)),
		/** Adds a task; planned at once with a `plan`, which only a person gives. */
		add: method(NewTask, Card),
		move: method(obj({ task: TaskId, column: Column }), Card),
		/**
		 * Changes the fields given, all in one transaction; the page's form sends a column with them, the agents' tool
		 * none. A `plan` is set whole, `null` takes the task off the calendar; only a person gives either. Planning
		 * moves no task and starts nothing.
		 */
		update: method(TaskChange, Card),
		remove: method(obj({ task: TaskId })),
		/**
		 * Starts a session for a task, as the person calling: a new session in Pi named by the task's title, its first
		 * message the title, the description and the task's id; the task is linked to it and moved to In progress. For a
		 * task whose session never got that message, sends it again; for one whose session was removed, starts anew.
		 * Refused where the session has its message, or is archived.
		 */
		start: method(obj({ task: TaskId }), Card),
		/** How a task's session stands, asked when its card can no longer read it. */
		standing: method(obj({ task: TaskId }), Standing),
	},
});
