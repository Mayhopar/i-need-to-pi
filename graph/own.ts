// What the plugin's facets share: a turn as it travels and is stored, the object a session's worker reports its turns
// to, the one a page reads a session's turns from, and the Selection of the sessions the app shows. The turn's own
// type and how it is made are turns.ts's.

import {
	anyOf,
	arr,
	attention,
	bool,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	touchedWithin,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { graphPlugin } from "./plugin.ts";
import { STEPS_MAX, type Turn as TurnOf } from "./turns.ts";

/** How far back the app looks for sessions. */
export const WINDOW_MS = 12 * 60 * 60_000;
/** The most sessions the app shows. */
export const SESSIONS_MAX = 20;
/** How many turns of a session the app shows, and how many of their newest calls each. */
export const APP_TURNS = 1;
export const APP_STEPS = 6;
/** How many turns of the main conversation are kept, and the pane shows. */
export const PANE_TURNS = 8;
/** How many turns of a subagent are kept: its newest. */
export const SUBAGENT_TURNS = 1;

const Text = union([str(), nul()]);

/** One tool call of a turn (turns.ts's `Step`). */
export const Step = obj({
	id: str({ max: 500 }),
	tool: str({ max: 500 }),
	summary: Text,
	startedAt: num(),
	endedAt: union([num(), nul()]),
	failed: bool(),
	input: Text,
	output: Text,
	nested: int({ min: 0 }),
});

/** One turn (turns.ts's `Turn`). */
export const Turn = obj({
	turn: int({ min: 1 }),
	prompt: Text,
	from: Text,
	startedAt: num(),
	endedAt: num(),
	steps: arr(Step, { max: STEPS_MAX }),
	dropped: int({ min: 0 }),
	reply: Text,
	outcome: union([oneOf("answered", "failed", "stopped"), nul()]),
	error: Text,
});
export type Turn = Static<typeof Turn>;

// The two say the same turn: a change of one that the other doesn't follow fails the type check here.
(turn: TurnOf): Turn => turn;
(turn: Turn): TurnOf => turn;

/**
 * A turn as the server stores it: `Turn` with no bound at all (no length, no least, no list of outcomes). Chord takes a
 * schema's bounds into its fingerprint, so a stored cell or a store's own contract made of the bounded one would stop
 * opening the day a bound is tuned; the wire's `Turn` may change freely, this one only with a migration.
 */
export const StoredTurn = obj({
	turn: int(),
	prompt: Text,
	from: Text,
	startedAt: num(),
	endedAt: num(),
	steps: arr(
		obj({
			id: str(),
			tool: str(),
			summary: Text,
			startedAt: num(),
			endedAt: union([num(), nul()]),
			failed: bool(),
			input: Text,
			output: Text,
			nested: int(),
		}),
	),
	dropped: int(),
	reply: Text,
	outcome: Text,
	error: Text,
});
export type StoredTurn = Static<typeof StoredTurn>;

/**
 * A stored turn as the wire takes it. Cast: only `GraphFeed.report` writes one, from a checked `Turn`; its calls are
 * cut to today's `STEPS_MAX`, the one bound a later version may have lowered.
 */
export function turnOf(stored: StoredTurn): Turn {
	const over = stored.steps.length - STEPS_MAX;
	const cut = over > 0 ? { ...stored, steps: stored.steps.slice(over), dropped: stored.dropped + over } : stored;
	return cut as Turn;
}

/**
 * One kept turn of a session: its conversation, when that conversation began (its first entry's time; 0: unknown),
 * the conversation that spawned it ("": none, a top-level one) and the turn.
 */
export const TurnRow = obj({ conversation: ConversationKey, began: num(), owner: str({ max: 40 }), turn: Turn });
export type TurnRow = Static<typeof TurnRow>;

/**
 * What a worker reports of one conversation: the newest entry it folded (`through`), the turns it keeps now by id (the
 * others stored are dropped) and those that changed since its last report.
 */
export const Report = obj({
	conversation: ConversationKey,
	began: num(),
	owner: str({ max: 40 }),
	through: int({ min: 0 }),
	keep: arr(int({ min: 1 }), { max: PANE_TURNS }),
	turns: arr(Turn, { max: PANE_TURNS }),
});
export type Report = Static<typeof Report>;

/** The most conversations a worker follows at once: its main one and its subagents not archived. */
export const FOLLOWED_MAX = 2000;

/** What the server kept of one conversation: the newest entry folded into it, when it began, and its turns. */
export const Resumed = obj({
	conversation: ConversationKey,
	through: int({ min: 0 }),
	began: num(),
	turns: arr(Turn, { max: PANE_TURNS }),
});
export type Resumed = Static<typeof Resumed>;

/**
 * Where a session's worker reports its conversations' turns. The session is the worker's own, never the call's.
 * `resume` names the conversations the worker follows now: what is kept of any other is dropped, and what is kept of
 * those it wants (the ones it just began to follow) is answered, so a worker goes on from it and reads back only what
 * came after.
 */
export const GraphFeed = graphPlugin.remote("feed", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		report: method(Report),
		resume: method(
			obj({
				conversations: arr(ConversationKey, { max: FOLLOWED_MAX }),
				want: arr(ConversationKey, { max: FOLLOWED_MAX }),
			}),
			arr(Resumed),
		),
	},
});

/**
 * A session's kept turns, for whoever may read its transcripts: `latest`, each conversation's newest turn with its
 * newest `APP_STEPS` calls (what the app shows of every session); `turns`, all of them (the pane's one session).
 */
export const SessionGraph = graphPlugin.remote("session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { latest: arr(TurnRow), turns: arr(TurnRow) },
});

/**
 * The sessions the app shows: touched within `WINDOW_MS`, or at work, or waiting for the person, whatever their age;
 * the newest touch first.
 */
export const RecentSessions = graphPlugin.selection("recent-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(touchedWithin(WINDOW_MS), attention("working", "needs-you")),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The newest turn of each conversation among `rows`, cut to its newest `steps` calls: the server's `latest`. */
export function latestOf(rows: readonly TurnRow[], steps: number): TurnRow[] {
	const newest = new Map<string, TurnRow>();
	for (const row of rows) {
		const seen = newest.get(row.conversation);
		if (seen === undefined || row.turn.turn > seen.turn.turn) newest.set(row.conversation, row);
	}
	return [...newest.values()].map((row) => {
		const over = row.turn.steps.length - steps;
		if (over <= 0) return row;
		return { ...row, turn: { ...row.turn, steps: row.turn.steps.slice(over), dropped: row.turn.dropped + over } };
	});
}
