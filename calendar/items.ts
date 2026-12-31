// What the calendar holds, tasks and automations alike, and how its menu groups them, with nothing of Pi in it.

import { addDays, dayKey, endsOf, startOfDay } from "./dates.ts";
import { DEFAULT_MINUTES, type Plan, type Segment, segmentsOf } from "./geometry.ts";
import { runsOn } from "./runs.ts";
import type { Summary } from "./status.ts";

export type TaskItem = {
	readonly kind: "task";
	readonly key: `task:${string}`;
	readonly id: string;
	readonly title: string;
	readonly done: boolean;
	readonly plan?: Plan | undefined;
};

export type AutomationItem = {
	readonly kind: "automation";
	readonly key: `automation:${string}`;
	readonly id: string;
	readonly workspace: string;
	readonly name: string;
	/** The chat it writes to. */
	readonly chat?: string | undefined;
	/** `null`: it has not published its summary yet. */
	readonly phase: "waiting" | "paused" | "done" | null;
	readonly nextAt?: number | undefined;
	/** Minutes between runs, 0 for once; absent while not known. */
	readonly every?: number | undefined;
	readonly once: boolean;
	readonly failed: boolean;
};

export type Item = TaskItem | AutomationItem;

/** A task as the board shows its card. */
export function taskItem(card: {
	readonly id: string;
	readonly title: string;
	readonly column: string;
	readonly plan?: Plan | undefined;
}): TaskItem {
	const { id, title, column, plan } = card;
	return { kind: "task", key: `task:${id}`, id, title, done: column === "done", plan };
}

/** An automation as the Automation plugin's list has it, with what its chat is called and how often it runs. */
export function automationItem(
	row: {
		readonly id: string;
		readonly workspace: string;
		readonly name: string;
		readonly summary: Summary | null;
	},
	{
		chat,
		every,
		nextAt,
	}: {
		readonly chat?: string | undefined;
		readonly every?: number | undefined;
		/** Its next run as it says itself, 0 for none: the list may still have the one before. */
		readonly nextAt?: number | undefined;
	},
): AutomationItem {
	const { id, workspace, name, summary } = row;
	return {
		kind: "automation",
		key: `automation:${id}`,
		id,
		workspace,
		name,
		chat,
		phase: summary?.phase ?? null,
		nextAt: nextAt || summary?.nextAt,
		every: summary?.once ? 0 : every,
		once: summary?.once ?? false,
		failed: summary?.failed ?? false,
	};
}

/** `rows` with the one of `change`'s id changed as the person asked, until its owner says the same. */
export function patched<Row extends { readonly id: string }>(
	rows: readonly Row[],
	change: Partial<Row> & { readonly id: string },
): readonly Row[] {
	return rows.map((row) => (row.id === change.id ? { ...row, ...change } : row));
}

/** When an item is, as far as it is planned: a task's plan, the next run of an automation that waits. */
export function spanOf(item: Item): Plan | undefined {
	if (item.kind === "task") return item.plan;
	return item.phase !== "waiting" || item.nextAt === undefined
		? undefined
		: { start: item.nextAt, minutes: DEFAULT_MINUTES };
}

/** The runs of an automation on `day`: only one that waits has any. */
const runsOf = (item: AutomationItem, day: Date, ends: ReturnType<typeof endsOf>) =>
	runsOn(day, { nextAt: spanOf(item)?.start, every: item.every }, ends);

/** A part of an item on one day of the hour grid. */
export type Piece = Segment & {
	/** Its own among the pieces of its day. */
	readonly key: string;
	readonly item: Item;
	/** When what it is a part of starts. */
	readonly at: number;
	/** A later run of an automation: it follows from the next one. */
	readonly computed: boolean;
};

/** What stands on `day` at its time, the earliest first: tasks with a plan, done ones too, and the runs of automations. */
export function piecesOn(day: Date, items: readonly Item[]): readonly Piece[] {
	const ends = endsOf(day);
	const before = addDays(day, -1);
	const from = [
		{ day: before, ends: endsOf(before) },
		{ day, ends },
	];
	const pieces = items.flatMap((item): Piece[] => {
		if (item.kind === "task") {
			const { key, plan } = item;
			return plan === undefined
				? []
				: segmentsOf(plan, [day], [ends]).map((part) => ({ ...part, key, item, at: plan.start, computed: false }));
		}
		// The day before's last run may reach over midnight.
		return from.flatMap((one) =>
			runsOf(item, one.day, one.ends).timed.flatMap(({ at, next }) =>
				segmentsOf({ start: at, minutes: DEFAULT_MINUTES }, [day], [ends]).map((part) => ({
					...part,
					key: `${item.key}:${at}`,
					item,
					at,
					computed: !next,
				})),
			),
		);
	});
	return pieces.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The automations that run too often on `day` to be shown run by run. */
export function frequentOn(day: Date, items: readonly Item[]): readonly AutomationItem[] {
	const ends = endsOf(day);
	return items.filter(
		(item): item is AutomationItem => item.kind === "automation" && runsOf(item, day, ends).more > 0,
	);
}

/** An item on one day of a month. */
export type Entry = {
	readonly item: Item;
	/** An automation's next run is on another day: those of this one follow from it. */
	readonly computed: boolean;
	/** It stands for more runs than a day shows one by one. */
	readonly frequent: boolean;
};

/**
 * What a month lists on `day`, each item once: the tasks with a plan, done ones too, then the automations that wait, on
 * the days their runs start; both by time.
 */
export function entriesOn(day: Date, items: readonly Item[]): readonly Entry[] {
	const ends = endsOf(day);
	const tasks = piecesOn(
		day,
		items.filter(({ kind }) => kind === "task"),
	).map(({ item }) => ({ item, computed: false, frequent: false }));
	const automations = items.flatMap((item) => {
		if (item.kind !== "automation") return [];
		const {
			timed: [first],
			more,
		} = runsOf(item, day, ends);
		if (first === undefined && more === 0) return [];
		// With no run at its time there are so many that the first is soon after 00:00.
		return [{ at: first?.at ?? day.getTime(), item, computed: first?.next !== true, frequent: more > 0 }];
	});
	automations.sort((a, b) => a.at - b.at);
	return [...tasks, ...automations.map(({ at: _, ...entry }) => entry)];
}

/** The planned items of a day, or of all the days before today. */
export type Group = { readonly heading: "earlier" | Date; readonly rows: readonly Item[] };

export type Menu = {
	readonly planned: readonly Group[];
	/** Tasks without a plan, in the given order. */
	readonly toPlan: readonly TaskItem[];
	/** Automations that wait for nothing: paused, done, or not heard of yet. */
	readonly quiet: readonly AutomationItem[];
};

/** What people read an item by. */
export function titleOf(item: Item): string {
	return item.kind === "task" ? item.title : item.name;
}

/** The menu as of `now`. A done task is nowhere in it, planned or not. */
export function menuOf(items: readonly Item[], now: number): Menu {
	const timed: { at: number; item: Item }[] = [];
	const toPlan: TaskItem[] = [];
	const quiet: AutomationItem[] = [];
	for (const item of items) {
		if (item.kind === "automation") {
			// One that waits without saying for when is due now, as its status reads.
			if (item.phase === "waiting") timed.push({ at: item.nextAt ?? now, item });
			else quiet.push(item);
		} else if (!item.done) {
			if (item.plan) timed.push({ at: item.plan.start, item });
			else toPlan.push(item);
		}
	}
	timed.sort((a, b) => a.at - b.at || titleOf(a.item).localeCompare(titleOf(b.item)));

	const today = startOfDay(new Date(now)).getTime();
	const groups = new Map<string, { heading: "earlier" | Date; rows: Item[] }>();
	for (const { at, item } of timed) {
		const heading = at < today ? "earlier" : startOfDay(new Date(at));
		const key = heading === "earlier" ? heading : dayKey(heading);
		const group = groups.get(key);
		if (group) group.rows.push(item);
		else groups.set(key, { heading, rows: [item] });
	}
	return { planned: [...groups.values()], toPlan, quiet };
}
