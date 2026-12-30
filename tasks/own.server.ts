// What only the plugin's server code shares: a task as its row is stored, a task's link to its session, its plan's row
// and the store's own contract (held by the board in server.ts, and by the tests, which set up a half-made start through it).

import { arr, bool, method, num, obj, queries, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Card, NewTask, TaskChange, TaskId } from "./contract.ts";
import { tasksPlugin } from "./plugin.ts";

/**
 * A task as its row is stored: a schema of its own, plain values with no bounds and no lists, so a change of the
 * wire's (a column added, a bound moved) is no change of stored data. Read through `taskOf`.
 */
export const Stored = obj({
	id: str(),
	title: str(),
	description: str(),
	priority: str(),
	column: str(),
	createdAt: num(),
});

export const Link = obj({ task: TaskId, session: WorkspaceId, sent: bool() });
export type Link = Static<typeof Link>;

/** A task's plan as its row is stored: plain numbers, bounded where a plan comes in (contract.ts's `Plan`). */
export const PlanRow = obj({ task: TaskId, start: num(), minutes: num() });
export type PlanRow = Static<typeof PlanRow>;

/** A task and the session meant: a write that names both changes nothing once the task has another session. */
const OfSession = obj({ task: TaskId, session: WorkspaceId });

export const BoardStore = tasksPlugin.local("store", {
	// 2: the links, `get`, `link`, `sent` and `unlink`. 3: the plans.
	version: 3,
	params: {},
	members: {
		cards: queries(obj({ card: Stored }), { all: obj({}) }),
		links: queries(Link, { all: obj({}) }),
		plans: queries(PlanRow, { all: obj({}) }),
		list: method(obj({}), arr(Card)),
		get: method(obj({ task: TaskId }), Card),
		add: method(NewTask, Card),
		change: method(TaskChange, Card),
		remove: method(obj({ task: TaskId })),
		/** Links a task to the session it started and moves it to In progress; refused where it has one. */
		link: method(OfSession, Card),
		/** Notes that the task's session got its first message. */
		sent: method(OfSession),
		/** Forgets the task's session (it was removed). */
		unlink: method(OfSession),
	},
});
