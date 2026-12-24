// What only the plugin's server code shares: a task as its row is stored, a task's link to its session, and the
// store's own contract (held by the board in server.ts, and by the tests, which set up a half-made start through it).

import { arr, bool, method, num, obj, queries, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AddArgs, Card, ChangeArgs, TaskId } from "./own.ts";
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

/** A task and the session meant: a write that names both changes nothing once the task has another session. */
const OfSession = obj({ task: TaskId, session: WorkspaceId });

export const BoardStore = tasksPlugin.local("store", {
	// 2: the links, `get`, `link`, `sent` and `unlink`.
	version: 2,
	params: {},
	members: {
		cards: queries(obj({ card: Stored }), { all: obj({}) }),
		links: queries(Link, { all: obj({}) }),
		list: method(obj({}), arr(Card)),
		get: method(obj({ task: TaskId }), Card),
		add: method(AddArgs, Card),
		change: method(ChangeArgs, Card),
		remove: method(obj({ task: TaskId })),
		/** Links a task to the session it started and moves it to In progress; refused where it has one. */
		link: method(OfSession, Card),
		/** Notes that the task's session got its first message. */
		sent: method(OfSession),
		/** Forgets the task's session (it was removed). */
		unlink: method(OfSession),
	},
});
