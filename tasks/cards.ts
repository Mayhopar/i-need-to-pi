// The board's rules, with nothing of Pi in them: the five columns and the priorities with their words, what a new
// card is, what a change leaves of one, the order cards keep, the filter by title, and which key press saves. The
// server and the page both go by these, and the tests read this file alone.

/** The columns, in the board's order. */
export const COLUMNS = ["backlog", "in-progress", "blocked", "review", "done"] as const;
export type Column = (typeof COLUMNS)[number];

/** A column's name as people read it. */
export const LABELS: Readonly<Record<Column, string>> = {
	backlog: "Backlog",
	"in-progress": "In progress",
	blocked: "Blocked",
	review: "Review",
	done: "Done",
};

/** The priorities, as the pickers list them. */
export const PRIORITIES = ["none", "urgent", "high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** A priority's name as people read it. */
export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
	none: "No priority",
	urgent: "Urgent",
	high: "High",
	medium: "Medium",
	low: "Low",
};

/** The bounds of a task's texts, and how many tasks the board holds. */
export const TITLE_MAX = 500;
export const DESCRIPTION_MAX = 20_000;
export const TASKS_MAX = 500;

/** A task as the board keeps it. */
export type Card = {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly priority: Priority;
	readonly column: Column;
	/** When it was made, in milliseconds. */
	readonly createdAt: number;
};

/** What a new task may say; all but the title has a default. */
export type NewCard = {
	readonly title: string;
	readonly description?: string | undefined;
	readonly priority?: Priority | undefined;
	readonly column?: Column | undefined;
};

/** What a change may name; a field left out stays. */
export type CardChange = Partial<Pick<Card, "title" | "description" | "priority" | "column">>;

/** `raw` without the space around it; null when nothing is left. */
export function cleanTitle(raw: string): string | null {
	const title = raw.trim();
	return title === "" ? null : title;
}

/** The card `input` makes, in the backlog with no priority unless it says otherwise; null without a title. */
export function newCard<Id extends string>(input: NewCard, id: Id, now: number): (Card & { readonly id: Id }) | null {
	const title = cleanTitle(input.title);
	if (title === null) return null;
	return {
		id,
		title,
		description: input.description ?? "",
		priority: input.priority ?? "none",
		column: input.column ?? "backlog",
		createdAt: now,
	};
}

/** `card` with the fields `change` names; null when it would leave no title. */
export function changed<C extends Card>(card: C, change: CardChange): C | null {
	const title = change.title === undefined ? card.title : cleanTitle(change.title);
	if (title === null) return null;
	return {
		...card,
		title,
		description: change.description ?? card.description,
		priority: change.priority ?? card.priority,
		column: change.column ?? card.column,
	};
}

/** The cards in the order they were made (the id settles a tie). */
export function ordered<C extends Card>(cards: readonly C[]): C[] {
	return [...cards].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Whether `card`'s title holds `query`, whatever the case; an empty query takes every card. */
export function matches(card: Pick<Card, "title">, query: string): boolean {
	const wanted = query.trim().toLowerCase();
	return wanted === "" || card.title.toLowerCase().includes(wanted);
}

/** Every column in order, each with its cards that pass `query`, in the order they were made. */
export function columnsOf<C extends Card>(
	cards: readonly C[],
	query: string,
): { readonly column: Column; readonly label: string; readonly cards: readonly C[] }[] {
	const shown = ordered(cards).filter((card) => matches(card, query));
	return COLUMNS.map((column) => ({
		column,
		label: LABELS[column],
		cards: shown.filter((card) => card.column === column),
	}));
}

/** Whether a key press is Cmd+Enter or Ctrl+Enter: save, in a form. */
export function isSave(event: {
	readonly key: string;
	readonly metaKey: boolean;
	readonly ctrlKey: boolean;
	readonly isComposing?: boolean;
}): boolean {
	return event.key === "Enter" && (event.metaKey || event.ctrlKey) && event.isComposing !== true;
}
