// The board's rules, with nothing of Pi in them: the five columns and the priorities with their words, what a new
// card is, what a change leaves of one, the order cards keep, the filter by title, which key press saves, and for a
// task that starts a session: the session's name, its first message and how its state reads. The server and the page
// both go by these, and the tests read this file alone.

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
export type Task = {
	readonly id: string;
	readonly title: string;
	readonly description: string;
	readonly priority: Priority;
	readonly column: Column;
	/** When it was made, in milliseconds. */
	readonly createdAt: number;
};

/** A task as the board shows it: with the session it started, once it did. */
export type Card = Task & { readonly session?: string | undefined };

/** What a new task may say; all but the title has a default. */
export type NewCard = {
	readonly title: string;
	readonly description?: string | undefined;
	readonly priority?: Priority | undefined;
	readonly column?: Column | undefined;
};

/** What a change may name; a field left out stays. */
export type CardChange = Partial<Pick<Task, "title" | "description" | "priority" | "column">>;

/** `raw` without the space around it; null when nothing is left. */
export function cleanTitle(raw: string): string | null {
	const title = raw.trim();
	return title === "" ? null : title;
}

/** The card `input` makes, in the backlog with no priority unless it says otherwise; null without a title. */
export function newCard<Id extends string>(input: NewCard, id: Id, now: number): (Task & { readonly id: Id }) | null {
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
export function changed<C extends Task>(card: C, change: CardChange): C | null {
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
export function ordered<C extends Task>(cards: readonly C[]): C[] {
	return [...cards].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Whether `card`'s title holds `query`, whatever the case; an empty query takes every card. */
export function matches(card: Pick<Task, "title">, query: string): boolean {
	const wanted = query.trim().toLowerCase();
	return wanted === "" || card.title.toLowerCase().includes(wanted);
}

/** Every column in order, each with its cards that pass `query`, in the order they were made. */
export function columnsOf<C extends Task>(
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

/** The longest name Pi gives a session. */
const NAME_MAX = 200;

/** The name of the session a task starts: its title on one line, cut at a name's bound. */
export function sessionName(title: string): string {
	return title.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}

/** What a task says to the session it starts: its title, then its description where it has one. */
export function firstMessage(card: Pick<Task, "title" | "description">): string {
	const description = card.description.trim();
	return description === "" ? card.title : `${card.title}\n\n${description}`;
}

/** How a task's session stands, as its card says it. */
export type SessionState = "started" | "working" | "needs-you" | "done" | "failed";

/** A session's state as people read it. */
export const SESSION_LABELS: Readonly<Record<SessionState, string>> = {
	started: "Started",
	working: "Working",
	"needs-you": "Needs you",
	done: "Done",
	failed: "Failed",
};

/**
 * A session's state from its row in Pi: what it asks of its viewers now (`attention`), and, when it asks nothing,
 * whether it has answered yet (its summary's `answeredAt`): done, or only started.
 */
export function sessionState(activity: {
	readonly attention: "none" | "working" | "needs-you" | "failed";
	readonly summary: Readonly<Record<string, unknown>> | null;
}): SessionState {
	if (activity.attention !== "none") return activity.attention;
	return typeof activity.summary?.answeredAt === "number" ? "done" : "started";
}
