// Keeps the board: one row per task in Pi's store on the server, shown live to the owners' pages and changed by them
// and by the agents' tools (through each session's worker). Also serves the agent tools' switches.

import {
	allow,
	arr,
	constant,
	defineFacet,
	invalid,
	json,
	method,
	num,
	obj,
	queries,
	query,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { changed, newCard, ordered, TASKS_MAX } from "./cards.ts";
import { AddArgs, Board, Card, ChangeArgs, TASKS_SWITCHES, TaskId, TasksToolsKind } from "./own.ts";
import { tasksPlugin } from "./plugin.ts";

const Rows = tasksPlugin.table("tasks", {
	version: 1,
	columns: { id: str(), at: num(), card: json(Card, { version: 1 }) },
	key: ["id"],
});

const BoardStore = tasksPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		cards: queries(obj({ card: Card }), { all: obj({}) }),
		list: method(obj({}), arr(Card)),
		add: method(AddArgs, Card),
		change: method(ChangeArgs, Card),
		remove: method(obj({ task: TaskId })),
	},
});

/** The agent tools' switches, a value per tools thing. */
const TasksSwitches = tasksPlugin.thingValue(TasksToolsKind, "switches", switchesValue(TASKS_SWITCHES));

const noTitle = () => invalid("args", "tasks: a task needs a title");
const noTask = (task: string) =>
	invalid("args", `tasks: no task ${task} on the board (it may have been deleted): list the tasks for their ids`);

export default defineFacet((host) => {
	serveToolSwitches(host, TasksToolsKind, TASKS_SWITCHES, TasksSwitches);
	host.serve(BoardStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			cards: self.queries(
				rows,
				{ reads: ["card"], map: ({ card }) => ({ card }) },
				{ all: (_args: object) => query(Rows) },
			),
			list: (_args, ctx) =>
				self.tx(async (tx) => {
					const cards: Card[] = [];
					for await (const { card } of tx.rows(rows, query(Rows))) cards.push(card);
					return ordered(cards);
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
					return card;
				}, ctx),
			remove: ({ task }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { id: task })) === undefined) throw noTask(task);
					tx.delete(rows, { id: task });
					return null;
				}, ctx),
		};
	});
	host.serve(
		Board,
		(_params, _principal, _admitted, self) => {
			const store = self.get(BoardStore, {});
			const found = self.liveQuery(store.cards.all, {}, { first: TASKS_MAX });
			return {
				cards: self.derive([found], ([{ rows }]) => ordered(rows.map(({ card }) => card))),
				list: (args, ctx) => store.list(args, ctx),
				add: (args, ctx) => store.add(args, ctx),
				move: (args, ctx) => store.change(args, ctx),
				update: (args, ctx) => store.change(args, ctx),
				remove: (args, ctx) => store.remove(args, ctx),
			};
		},
		{
			// The owners' pages, and any session's worker: the agents' tools call the board through it.
			admit: (params, principal, self) =>
				principal.kind === "worker" ? constant(allow({})) : admitOwner(params, principal, self),
		},
	);
});
