// What the calendar shows, read and followed: the board's tasks and the Automation plugin's automations as the items
// of items.ts, and the one place that changes them. A change shows at once and goes back if it is refused, with the
// refusal's words.

import { epochOf, type IdOf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	type Hold,
	useAction,
	useHeld,
	useHeldEach,
	useMessages,
	useRegistry,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { startTransition, useEffect, useEffectEvent, useMemo, useOptimistic, useState } from "react";
import { Board, type Card, type Plan, type TaskId } from "../tasks/contract.ts";
import { TasksPane } from "../tasks/own.web.ts";
import { type AutomationItem, automationItem, type Item, moved, replanned, rescheduled, taskItem } from "./items.ts";
import { messages } from "./messages.ts";
import { calendarPlugin } from "./plugin.ts";
import { tickedColumn } from "./tick.ts";
import { AutomationKind, type AutomationSummary, Automations } from "./vendor/automation/contract.ts";

/** What the calendar reads of the board. */
const CARDS = ["cards"] as const;
/** What it reads of an automation that waits: how often it runs is not in the list. */
const TIMING = ["timing"] as const;

const SCREEN = calendarPlugin.id("pane");
const NO_CARDS: readonly Card[] = [];

/** How one kind of item stands: `missing` while its plugin is off or the reader may not see it. */
export type Source =
	| { readonly kind: "loading" | "ready" | "missing" }
	| { readonly kind: "failed"; readonly error: string };

export type CalendarData = {
	readonly items: readonly Item[];
	readonly tasks: Source;
	readonly automations: Source;
	/** Loads more automations, where there are more than those that wait. */
	readonly more: { readonly load: () => void; readonly pending: boolean } | undefined;
	/** Plans a task, or takes it off the calendar with `null`. */
	readonly plan: (task: TaskId, plan: Plan | null) => void;
	/** Moves a task to Done, or a done one back to where it was. */
	readonly tick: (task: TaskId) => void;
	/** Moves an automation's next run. */
	readonly reschedule: (automation: AutomationItem, next: number) => void;
	/** Whether a drag may move an item: a task, and an automation that waits and that the reader may change. */
	readonly canMove: (item: Item) => boolean;
	/** Says why the calendar itself won't do what was asked. */
	readonly refuse: (why: "past") => void;
	/** Why the last change was refused. */
	readonly error: string | undefined;
};

export function useCalendarData(): CalendarData {
	const tasks = useTasks();
	const automations = useAutomations();
	const items = useMemo(() => [...tasks.items, ...automations.items], [tasks.items, automations.items]);
	const { t } = useMessages(messages);
	/** What was changed last: the refusal shown is that one's. */
	const [last, setLast] = useState<"task" | "automation" | "past">("task");
	const errors = { task: tasks.error, automation: automations.error, past: t("past") };
	return {
		items,
		tasks: tasks.source,
		automations: automations.source,
		more: automations.more,
		plan: (task, plan) => {
			setLast("task");
			tasks.plan(task, plan);
		},
		tick: (task) => {
			setLast("task");
			tasks.tick(task);
		},
		reschedule: (automation, next) => {
			setLast("automation");
			automations.reschedule(automation, next);
		},
		canMove: (item) => (item.kind === "task" ? tasks.source.kind === "ready" : automations.canMove(item)),
		refuse: setLast,
		error: errors[last] ?? automations.listError,
	};
}

const OFF = { kind: "unavailable", why: undefined } as const;

/**
 * The board, held while `asked`. With Tasks off its hold would load for ever, waiting for the plugin to come: what says
 * that it is off is that the page has no pane of it.
 */
export function useBoard(asked = true): Hold<typeof Board, typeof CARDS> {
	const hold = useHeld(Board, asked ? {} : undefined, CARDS);
	const parts = useRegistry(SessionParts);
	return parts?.every(({ part }) => part !== TasksPane.part) ? OFF : hold;
}

/** A change of a task as the person asked, shown until the board says the same. */
type Change = { readonly task: TaskId } & ({ readonly plan: Plan | null } | { readonly column: Card["column"] });

const changed = (cards: readonly Card[], change: Change): readonly Card[] =>
	"plan" in change ? replanned(cards, change) : moved(cards, change);

/** The column each task was last seen in while it was not done, for as long as the page is open. */
const undone = new Map<TaskId, Card["column"]>();

function useTasks() {
	const hold = useBoard();
	const held = hold.kind === "ready" ? hold.held : undefined;
	const board = held?.plain;
	const action = useAction(board);
	const [cards, guess] = useOptimistic(held?.data.cards ?? NO_CARDS, changed);
	useEffect(() => {
		for (const { id, column } of held?.data.cards ?? NO_CARDS) if (column !== "done") undone.set(id, column);
	}, [held?.data.cards]);
	const items = useMemo(() => cards.map(taskItem), [cards]);
	const plan = (task: TaskId, plan: Plan | null) => {
		if (board === undefined) return;
		startTransition(async () => {
			guess({ task, plan });
			// `overlap`: a second task planned while the first's call is out goes too.
			await action.overlap((ctx) => board.update({ task, plan }, ctx));
		});
	};
	const tick = (task: TaskId) => {
		const card = cards.find(({ id }) => id === task);
		if (board === undefined || card === undefined) return;
		const column = tickedColumn(card.column, undone.get(task));
		startTransition(async () => {
			guess({ task, column });
			await action.overlap((ctx) => board.move({ task, column }, ctx));
		});
	};
	return { source: sourceOf(hold), items, plan, tick, error: action.error };
}

function useAutomations() {
	const list = useSelection(Automations, { workspace: PI_WORKSPACE, screen: SCREEN });
	const rows = useMemo(
		() =>
			list.kind !== "ready"
				? []
				: list.rows.map((row) => ({
						id: row.row,
						workspace: row.parent,
						name: row.name,
						// Cast: Pi checks an automation's summary against its kind's; none until it is first published.
						summary: row.summary as AutomationSummary | null,
					})),
		[list],
	);
	const waiting = useMemo(() => rows.filter(({ summary }) => summary?.phase === "waiting"), [rows]);
	const timings = useHeldEach(
		AutomationKind.contract,
		// Cast: the selection lists automations alone.
		waiting.map(({ id, workspace }) => ({ workspace, thing: id as IdOf<typeof AutomationKind> })),
		TIMING,
	);
	const chats = useTargetNames({ workspaces: rows.map(({ workspace }) => workspace) }).workspaces;
	/** Those that wait, held, by their ids. */
	const held = useMemo(
		() =>
			new Map<string, Extract<(typeof timings)[number], { kind: "ready" }>["held"]>(
				waiting.flatMap(({ id }, index) => {
					const hold = timings[index];
					return hold?.kind === "ready" ? [[id, hold.held] as const] : [];
				}),
			),
		[waiting, timings],
	);
	const [items, guess] = useOptimistic(
		useMemo(
			() =>
				rows.map((row) => {
					const timing = held.get(row.id)?.data.timing;
					return automationItem(row, {
						chat: chats.get(row.workspace)?.name,
						every: timing?.every,
						nextAt: timing?.nextAt,
					});
				}),
			[rows, held, chats],
		),
		rescheduled,
	);
	const change = useAction();
	const reschedule = ({ id }: AutomationItem, next: number) => {
		const edit = held.get(id)?.can.edit;
		if (edit === undefined) return;
		startTransition(async () => {
			guess({ automation: id, next });
			await change.overlap((ctx) => edit.change({ next: epochOf(next) }, ctx));
		});
	};
	const canMove = ({ id, nextAt }: AutomationItem) => nextAt !== undefined && held.get(id)?.can.edit !== undefined;

	// The list has those that wait first: it is read on until the last of them is in, the rest when asked for.
	const more = useAction();
	const load = () => void more.run((ctx) => (list.kind === "ready" ? list.more(ctx) : undefined));
	const loadNow = useEffectEvent(load);
	const hasMore = list.kind === "ready" && list.moreAfter;
	const unread = hasMore && more.error === undefined && rows.at(-1)?.summary?.phase === "waiting";
	useEffect(() => {
		// `rows`: again after each page.
		if (unread && !more.pending && rows.length > 0) loadNow();
	}, [unread, more.pending, rows]);

	return {
		source: sourceOf(list),
		items,
		more: hasMore && !unread ? { load, pending: more.pending } : undefined,
		reschedule,
		canMove,
		error: change.error,
		listError: more.error,
	};
}

/** A hold's or a list's answer without what it holds. */
function sourceOf(
	hold: { readonly kind: "loading" | "ready" | "unavailable" } | { readonly kind: "failed"; readonly error: string },
): Source {
	if (hold.kind === "failed") return hold;
	return { kind: hold.kind === "unavailable" ? "missing" : hold.kind };
}
