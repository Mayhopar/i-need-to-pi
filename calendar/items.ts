// What the calendar holds, tasks and automations alike, and how its menu groups them, with nothing of Pi in it.

import { dayKey, startOfDay } from "./dates.ts";
import type { Plan } from "./geometry.ts";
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
	{ chat, every }: { readonly chat?: string | undefined; readonly every?: number | undefined },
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
		nextAt: summary?.nextAt,
		every: summary?.once ? 0 : every,
		once: summary?.once ?? false,
		failed: summary?.failed ?? false,
	};
}

/** `cards` with one task's plan changed as the person asked, `null` for none, until the board says the same. */
export function replanned<Card extends { readonly id: string; readonly plan?: Plan | undefined }>(
	cards: readonly Card[],
	{ task, plan }: { readonly task: string; readonly plan: Plan | null },
): readonly Card[] {
	return cards.map((card) => (card.id === task ? { ...card, plan: plan ?? undefined } : card));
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
