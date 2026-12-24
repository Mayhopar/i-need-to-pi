// Keeps each session's turns as its worker reports them and shows them to whoever may read that session, so the page
// draws tool calls and prompts without reaching a worker. Serves the Selection of the sessions the app shows, and
// drops a removed session's turns.

import {
	type Admission,
	type AdmitSelf,
	allow,
	and,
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
import { APP_STEPS, GraphFeed, latestOf, RecentSessions, Report, SessionGraph, Turn, TurnRow } from "./own.ts";
import { graphPlugin } from "./plugin.ts";

/** The most rows one session's read takes: the main conversation's turns and a turn per subagent. */
const ROWS_MAX = 400;

/** One kept turn, by session, conversation and the turn's first entry. */
const Rows = graphPlugin.table("turns", {
	version: 1,
	columns: {
		session: SessionId,
		conversation: str<ConversationKey>(),
		turn: int(),
		began: num(),
		owner: str(),
		data: json(Turn, { version: 1 }),
	},
	key: ["session", "conversation", "turn"],
});

const TurnStore = graphPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		turns: queries(TurnRow, { ofSession: obj({ session: SessionId }) }),
		put: method(obj({ session: SessionId, report: Report })),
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
			put: ({ session, report }, ctx) =>
				self.tx(async (tx) => {
					const { conversation, began, owner, keep, turns } = report;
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
					return null;
				}, ctx),
			remove: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		GraphFeed,
		(_params, _principal, { session }, self) => {
			const store = self.get(TurnStore, {});
			return { report: (report, ctx) => store.put({ session, report }, ctx) };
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
			return {
				latest: self.derive([found], ([{ rows }]) => latestOf(rows, APP_STEPS)),
				turns: self.derive([found], ([{ rows }]) => [...rows]),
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
