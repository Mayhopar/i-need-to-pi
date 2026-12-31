// The board's rules, with nothing of Pi in them: the five columns and the priorities with their words, what a new
// card is, what a change leaves of one, how a form holds a plan, the order cards keep, the filter by title, which key
// press saves, and for a task that starts a session: the session's name, its first message and how its state reads.
// The server and the page both go by these, and the tests read this file alone.

/**
 * The columns, in the board's order. Stored with every task: taking one away or renaming it is a change of stored
 * data (a task that names it reads as the first one, `taskOf`), so it wants a migration; adding one does not.
 */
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

/**
 * The priorities, as the pickers list them. Stored with every task, as the columns are: taking one away or renaming
 * it is a change of stored data (a task that names it reads as `none`, `taskOf`).
 */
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

/** The bounds of a plan: its start from 2000 to 2100 (epoch milliseconds), its length in minutes up to a day. */
export const PLAN_START_MIN = Date.UTC(2000, 0, 1);
export const PLAN_START_MAX = Date.UTC(2100, 0, 1);
export const PLAN_MINUTES_MIN = 15;
export const PLAN_MINUTES_MAX = 1440;

/** When a task is planned: its start (epoch milliseconds) and how long it takes (whole minutes). */
export type Plan = { readonly start: number; readonly minutes: number };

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

/**
 * A task as the board shows it: with the session it started, once it did, `unsent` while that session has not got its
 * first message (the send failed: Start sends it again), and its plan while it has one.
 */
export type Card = Task & {
	readonly session?: string | undefined;
	readonly unsent?: boolean | undefined;
	readonly plan?: Plan | undefined;
};

/** What a new task may say; all but the title has a default. */
export type NewCard = {
	readonly title: string;
	readonly description?: string | undefined;
	readonly priority?: Priority | undefined;
	readonly column?: Column | undefined;
};

/** What a change may name; a field left out stays. */
export type CardChange = Partial<Pick<Task, "title" | "description" | "priority" | "column">>;

/** A task as its row is stored: plain values, whatever the lists above say now. */
export type StoredTask = Omit<Task, "priority" | "column"> & { readonly priority: string; readonly column: string };

/** A stored task as the board reads it: a column or a priority it no longer knows reads as the first one. */
export function taskOf<S extends StoredTask>(
	stored: S,
): Omit<S, "priority" | "column"> & Pick<Task, "priority" | "column"> {
	return {
		...stored,
		priority: (PRIORITIES as readonly string[]).includes(stored.priority) ? (stored.priority as Priority) : "none",
		column: (COLUMNS as readonly string[]).includes(stored.column) ? (stored.column as Column) : "backlog",
	};
}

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

export const samePlan = (a: Plan | null | undefined, b: Plan | null | undefined) =>
	a?.start === b?.start && a?.minutes === b?.minutes;

/** The fields a form holds. */
type FormFields = Pick<Task, "title" | "description" | "priority" | "column">;

/**
 * What a form saves: the fields of `draft` that differ from the card as it was when the form opened (`opened`), so a
 * field someone else changed meanwhile, which the form never touched, stays theirs. A plan goes whole, or as null
 * where the form cleared it; a draft without one says nothing of it. Null when it would leave no title.
 */
export function saveChange(
	opened: FormFields & { readonly plan?: Plan | undefined },
	draft: FormFields & { readonly plan?: Plan | null | undefined },
): (CardChange & { readonly plan?: Plan | null }) | null {
	const title = cleanTitle(draft.title);
	if (title === null) return null;
	const { plan } = draft;
	const stays = plan === undefined || samePlan(plan, opened.plan);
	return {
		...(title === opened.title ? {} : { title }),
		...(draft.description === opened.description ? {} : { description: draft.description }),
		...(draft.priority === opened.priority ? {} : { priority: draft.priority }),
		...(draft.column === opened.column ? {} : { column: draft.column }),
		...(stays ? {} : { plan }),
	};
}

/** Time `at` as a `datetime-local` field holds it: the reader's zone, to the minute. */
export function fieldTime(at: number): string {
	const date = new Date(at);
	const two = (part: number) => `${part}`.padStart(2, "0");
	const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/**
 * The time a `datetime-local` field's text says, in the reader's zone; null for an empty or half typed one, a day the
 * calendar lacks, or a time no plan may start at. An hour the clocks skip reads as the hour after it, one they repeat
 * as the first of the two.
 */
export function timeOfField(text: string): number | null {
	const parts = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/.exec(text);
	if (parts === null) return null;
	const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = parts
		.slice(1)
		.map((part) => Number(part ?? 0));
	if (hour > 23 || minute > 59 || second > 59) return null;
	const date = new Date(year, month - 1, day, hour, minute, second);
	if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
	const at = date.getTime();
	return at < PLAN_START_MIN || at > PLAN_START_MAX ? null : at;
}

/**
 * The plan a form's date `text` and length say; null without a time. A date the person left as it `opened` keeps its
 * start whole: the field shows neither its seconds nor which of a repeated hour it is.
 */
export function planOf(opened: Plan | undefined, text: string, minutes: number): Plan | null {
	const start = opened !== undefined && text === fieldTime(opened.start) ? opened.start : timeOfField(text);
	return start === null ? null : { start, minutes };
}

/** The lengths a form offers, in minutes, and the one a new plan starts with. */
const LENGTHS: readonly number[] = [15, 30, 45, 60, 90, 120, 180, 240, 480];
export const LENGTH_DEFAULT = 30;

/** The lengths a form offers, with the task's `own` in its place where it is another. */
export function lengthsWith(own: number | undefined): readonly number[] {
	return own === undefined || LENGTHS.includes(own) ? LENGTHS : [...LENGTHS, own].sort((a, b) => a - b);
}

/** A length as people read it: "45 minutes", "1.5 hours", "1 hour 40 minutes". */
export function lengthLabel(minutes: number): string {
	const said = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
	if (minutes < 60) return said(minutes, "minute");
	if (minutes % 30 === 0) return said(minutes / 60, "hour");
	return `${said(Math.floor(minutes / 60), "hour")} ${said(minutes % 60, "minute")}`;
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

/**
 * What a task says to the session it starts: its title, its description where it has one, and its id on the board, so
 * the session's agent finds its own card with the task tools.
 */
export function firstMessage(card: Pick<Task, "id" | "title" | "description">): string {
	const description = card.description.trim();
	const said = description === "" ? card.title : `${card.title}\n\n${description}`;
	return `${said}\n\n(Task ${card.id} on the Tasks board.)`;
}

/** How a task's session stands in Pi: none started, live, archived (it can be restored), or removed for good. */
export type SessionStanding = "none" | "live" | "archived" | "removed";

/**
 * What Start does for a task: `make` a session (none yet, or its session was removed); `send` the first message again
 * (the session is there but the message never reached it); nothing, because it has `started` or its session is
 * `archived`.
 */
export function startStep(link: {
	readonly session: SessionStanding;
	readonly sent: boolean;
}): "make" | "send" | "started" | "archived" {
	if (link.session === "none" || link.session === "removed") return "make";
	if (link.session === "archived") return "archived";
	return link.sent ? "started" : "send";
}

/** How a task's session stands, as its card says it. */
export type SessionState = "started" | "working" | "needs-you" | "idle" | "failed";

/** A session's state as people read it. */
export const SESSION_LABELS: Readonly<Record<SessionState, string>> = {
	started: "Started",
	working: "Working",
	"needs-you": "Needs you",
	idle: "Idle",
	failed: "Failed",
};

/**
 * A session's state from its row in Pi: what it asks of its viewers now (`attention`), and, when it asks nothing,
 * whether it has answered yet (its summary's `answeredAt`): idle (its turn ended; the task may not be done), or only
 * started.
 */
export function sessionState(activity: {
	readonly attention: "none" | "working" | "needs-you" | "failed";
	readonly summary: Readonly<Record<string, unknown>> | null;
}): SessionState {
	if (activity.attention !== "none") return activity.attention;
	return typeof activity.summary?.answeredAt === "number" ? "idle" : "started";
}
