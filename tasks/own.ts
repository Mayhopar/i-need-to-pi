// What the plugin's facets share: a task as it is stored and as it goes over the wire, the board that pages and
// agents' workers hold, the app's id, and the agent tools kind whose switches say which of the tools a place's agents
// get.

import {
	arr,
	type Brand,
	bool,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { COLUMNS, DESCRIPTION_MAX, PRIORITIES, TITLE_MAX } from "./cards.ts";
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

/**
 * A task as the board shows it: its row, the session it started once it did (the session's workspace), and `unsent`
 * while that session has not got its first message (Start sends it again).
 */
export const Card = obj({ ...TASK, session: opt(WorkspaceId), unsent: opt(bool()) });
export type Card = Static<typeof Card>;

/** How a task's session stands in Pi (cards.ts's `SessionStanding`). */
export const Standing = oneOf("none", "live", "archived", "removed");

const Title = str({ min: 1, max: TITLE_MAX });
const Description = str({ max: DESCRIPTION_MAX });

/** What `add` takes: a title, and what else differs from a plain task in the backlog. */
export const AddArgs = obj({
	title: Title,
	description: opt(Description),
	priority: opt(Priority),
	column: opt(Column),
});

/** What the agents' `update` tool takes: the task and only the fields to change (its column is `move`'s). */
export const UpdateArgs = obj({
	task: TaskId,
	title: opt(Title),
	description: opt(Description),
	priority: opt(Priority),
});

/** What a change takes: the task, and only the fields to change, its column among them. */
export const ChangeArgs = obj({
	task: TaskId,
	title: opt(Title),
	description: opt(Description),
	priority: opt(Priority),
	column: opt(Column),
});

/**
 * This Pi's one board, for its owners' pages and for every session's worker (the agents' tools). `cards` is followed:
 * a holder sees each change when it commits. A change names what it changes and nothing else.
 */
export const Board = tasksPlugin.remote("board", {
	// 2: `start`, `standing`, a card's `session` and `unsent`, a column in `update`.
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { cards: arr(Card) },
	methods: {
		/** Every task, in the order they were made. */
		list: method(obj({}), arr(Card)),
		add: method(AddArgs, Card),
		move: method(obj({ task: TaskId, column: Column }), Card),
		/** Changes the fields given; the page's form sends a column with them, the agents' tool none. */
		update: method(ChangeArgs, Card),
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

/** The app that draws the board. */
export const TasksApp = tasksPlugin.app("app");

/** The agents' tools, one switch each, in the order Settings shows them. */
export const TASKS_SWITCHES = ["list", "add", "move", "update", "remove"] as const;

/** The agent tools kind: one seeded in Pi, so every session's agents get the tools unless a place switches them off. */
export const TasksToolsKind = tasksPlugin.thing("tools", toolSwitches(TASKS_SWITCHES, "Tasks"));
