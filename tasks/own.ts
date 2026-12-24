// What the plugin's facets share: a task as it is stored and as it goes over the wire, the board that pages and
// agents' workers hold, the app's id, and the agent tools kind whose switches say which of the tools a place's agents
// get.

import {
	arr,
	type Brand,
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

/** A task as the store keeps its row (cards.ts's `Card`, its id branded, without its session). */
export const Task = obj(TASK);
export type Task = Static<typeof Task>;

/** A task as the board shows it: its row, and the session it started once it did (the session's workspace). */
export const Card = obj({ ...TASK, session: opt(WorkspaceId) });
export type Card = Static<typeof Card>;

const Title = str({ min: 1, max: TITLE_MAX });
const Description = str({ max: DESCRIPTION_MAX });

/** What `add` takes: a title, and what else differs from a plain task in the backlog. */
export const AddArgs = obj({
	title: Title,
	description: opt(Description),
	priority: opt(Priority),
	column: opt(Column),
});

/** What `update` takes: the task and only the fields to change. */
export const UpdateArgs = obj({
	task: TaskId,
	title: opt(Title),
	description: opt(Description),
	priority: opt(Priority),
});

/** What the store's one change takes: `update`'s fields and `move`'s column. */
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
	// 2: `start`, and a card's `session`.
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
		update: method(UpdateArgs, Card),
		remove: method(obj({ task: TaskId })),
		/**
		 * Starts a session for a task that has none, as the person calling: a new session in Pi named by the task's
		 * title, its first message the title and description; the task is linked to it and moved to In progress.
		 */
		start: method(obj({ task: TaskId }), Card),
	},
});

/** The app that draws the board. */
export const TasksApp = tasksPlugin.app("app");

/** The agents' tools, one switch each, in the order Settings shows them. */
export const TASKS_SWITCHES = ["list", "add", "move", "update", "remove"] as const;

/** The agent tools kind: one seeded in Pi, so every session's agents get the tools unless a place switches them off. */
export const TasksToolsKind = tasksPlugin.thing("tools", toolSwitches(TASKS_SWITCHES, "Tasks"));
