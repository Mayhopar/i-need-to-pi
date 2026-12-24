// Keeps each session's turns as its worker reports them and shows them to whoever may read that session, so the page
// draws tool calls and prompts without reaching a worker. Serves the Selection of the sessions the app shows, and
// drops a removed session's turns.
//
// What is stored, and the store's own contract, are made of schemas with no bounds (`StoredTurn`, plain texts and
// numbers): the bounds are the wire's (own.ts), checked as a report comes in and cut to as turns go out, so tuning one
// never stops the store from opening or a removed session's turns from being dropped.

import {
	type Admission,
	type AdmitSelf,
	allow,
	and,
	arr,
	constant,
	defineFacet,
	deny,
	eq,
	inArray,
	int,
	json,
	method,
	not,
	num,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, SessionAccess, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	APP_STEPS,
	GraphFeed,
	latestOf,
	PANE_TURNS,
	RecentSessions,
	type Resumed,
	SessionGraph,
	StoredTurn,
	type TurnRow,
	turnOf,
} from "./own.ts";
import { graphPlugin } from "./plugin.ts";

/** The most rows one session's read takes: the main conversation's turns and a turn per subagent. */
const ROWS_MAX = 400;

const CONVERSATION = str<ConversationKey>();

/** One kept turn, by session, conversation and the turn's first entry. */
const Rows = graphPlugin.table("turns", {
	version: 1,
	columns: {
		session: SessionId,
		conversation: CONVERSATION,
		turn: int(),
		began: num(),
		owner: str(),
		data: json(StoredTurn, { version: 1 }),
	},
	key: ["session", "conversation", "turn"],
});

/** One reported conversation: the newest entry its worker folded, and when it began. */
const Heads = graphPlugin.table("conversations", {
	version: 1,
	columns: { session: SessionId, conversation: CONVERSATION, through: int(), began: num() },
	key: ["session", "conversation"],
});

/** A stored turn with its conversation's facts, as a read answers it. */
const StoredRow = obj({ conversation: CONVERSATION, began: num(), owner: str(), turn: StoredTurn });

const TurnStore = graphPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		turns: queries(StoredRow, { ofSession: obj({ session: SessionId }) }),
		put: method(
			obj({
				session: SessionId,
				conversation: CONVERSATION,
				began: num(),
				owner: str(),
				through: int(),
				keep: arr(int()),
				turns: arr(StoredTurn),
			}),
		),
		resume: method(
			obj({ session: SessionId, conversations: arr(CONVERSATION), want: arr(CONVERSATION) }),
			arr(obj({ conversation: CONVERSATION, through: int(), began: num(), turns: arr(StoredTurn) })),
		),
		remove: method(obj({ session: SessionId })),
	},
});

export default defineFacet((host, self) => {
	serveSelections(host, [RecentSessions]);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(TurnStore, {})).remove({ session }, ctx);
	});
	host.serve(TurnStore, (_params, self) => {
		const rows = self.table(Rows);
		const heads = self.table(Heads);
		return {
			turns: self.queries(
				rows,
				{
					reads: ["conversation", "began", "owner", "data"],
					map: ({ conversation, began, owner, data }) => ({ conversation, began, owner, turn: data }),
				},
				// The key's index: a session's rows by conversation and turn.
				{
					ofSession: ({ session }: { session: SessionId }) => query(Rows).where((row) => eq(row.session, session)),
				},
			),
			put: ({ session, conversation, began, owner, through, keep, turns }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) =>
						and(
							eq(row.session, session),
							eq(row.conversation, conversation),
							...(keep.length === 0 ? [] : [not(inArray(row.turn, keep))]),
						),
					);
					for (const turn of turns)
						if (keep.includes(turn.turn))
							tx.put(rows, { session, conversation, turn: turn.turn, began, owner, data: turn });
					tx.put(heads, { session, conversation, through, began });
					return null;
				}, ctx),
			resume: ({ session, conversations, want }, ctx) =>
				self.tx(async (tx) => {
					const followed = new Set(want);
					const kept = new Map<ConversationKey, { through: number; began: number; turns: StoredTurn[] }>();
					// Read before the drops: a transaction's reads are of what is committed.
					for await (const head of tx.rows(
						heads,
						query(Heads).where((row) => eq(row.session, session)),
					)) {
						if (followed.has(head.conversation))
							kept.set(head.conversation, { through: head.through, began: head.began, turns: [] });
					}
					for await (const row of tx.rows(
						rows,
						query(Rows).where((each) => eq(each.session, session)),
					))
						kept.get(row.conversation)?.turns.push(row.data);
					// What the worker no longer follows (a subagent archived, another conversation made main) keeps nothing.
					const none = conversations.length === 0;
					tx.deleteWhere(rows, (row) =>
						none
							? eq(row.session, session)
							: and(eq(row.session, session), not(inArray(row.conversation, conversations))),
					);
					tx.deleteWhere(heads, (row) =>
						none
							? eq(row.session, session)
							: and(eq(row.session, session), not(inArray(row.conversation, conversations))),
					);
					return [...kept].map(([conversation, value]) => ({ conversation, ...value }));
				}, ctx),
			remove: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					tx.deleteWhere(heads, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		GraphFeed,
		(_params, _principal, { session }, self) => {
			const store = self.get(TurnStore, {});
			return {
				report: (report, ctx) => store.put({ session, ...report }, ctx),
				resume: async ({ conversations, want }, ctx): Promise<Resumed[]> =>
					(await store.resume({ session, conversations, want }, ctx)).map((each) => ({
						...each,
						// The newest the worker may keep, oldest first, each as the wire takes it.
						turns: each.turns
							.sort((a, b) => a.turn - b.turn)
							.slice(-PANE_TURNS)
							.map(turnOf),
					})),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("graph: a session's worker only"),
				),
		},
	);
	host.serve(
		SessionGraph,
		({ session }, _principal, _admitted, self) => {
			const found = self.liveQuery(self.get(TurnStore, {}).turns.ofSession, { session }, { first: ROWS_MAX });
			const wire = self.derive([found], ([{ rows }]) =>
				rows.map((row): TurnRow => ({ ...row, turn: turnOf(row.turn) })),
			);
			return {
				latest: self.derive([wire], ([rows]) => latestOf(rows, APP_STEPS)),
				turns: wire,
			};
		},
		{ admit: admitReader },
	);
});

/**
 * Admits whoever may read session `session`'s transcripts (Read on its agent thing, `SessionAccess`'s answer, live: a
 * person losing it is refused at once) and the server; never a worker.
 */
function admitReader(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	switch (principal.kind) {
		case "server":
			return constant(allow({}));
		case "worker":
			return constant(deny("graph: for people"));
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) =>
				given?.ticks.includes("read") === true ? allow({}) : deny("graph: no access to this session"),
			);
		}
	}
}
