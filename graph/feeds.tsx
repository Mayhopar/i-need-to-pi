// What the page holds of the sessions it draws, as the model takes it (model.ts's `SessionFacts`): each session's row
// from the World, its agent thing's conversations and subagents, and the turns its worker reported, all read from the
// server and followed live. Nothing here reaches a session's worker, and nothing asks on a timer.

import {
	NO_TIME,
	PI_WORKSPACE,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN, type RunState, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useSelection, useTargetNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ConversationFacts, RunFacts, SessionFacts, TurnRow } from "./model.ts";
import { RecentSessions, SESSIONS_MAX, SessionGraph } from "./own.ts";
import { GraphApp } from "./own.web.ts";

/** What is read of a session's agent thing. */
const AGENT = ["conversations", "subagents", "main"] as const;
const LATEST = ["latest"] as const;
const TURNS = ["turns"] as const;
const INFO = ["info"] as const;
const INFO_ACTIVITY = ["info", "activity"] as const;

/** A run as the agent thing reports it, as the model takes it. */
function runOf(run: RunState): RunFacts {
	switch (run.kind) {
		case "busy": {
			const step = run.work?.step;
			return {
				kind: "busy",
				startedAt: run.work?.startedAt ?? null,
				step: step?.kind ?? null,
				tools: step?.kind === "tools" ? step.names : [],
			};
		}
		case "failed":
			return { kind: "failed", reason: run.detail ?? run.reason };
		case "stopped":
			return { kind: "stopped" };
		case "idle":
			return { kind: "idle" };
	}
}

/** A conversation's row of the agent thing, as the model takes it. */
function conversationOf(row: {
	readonly conversation: string;
	readonly name: string;
	readonly run: RunState;
	readonly lastActivityAt: number;
}): ConversationFacts {
	return {
		conversation: row.conversation,
		name: row.name,
		run: runOf(row.run),
		lastActivityAt: row.lastActivityAt === NO_TIME ? 0 : row.lastActivityAt,
		// At rest with no activity yet: about to start, as Pi's own subagents chip reads it.
		starting: row.run.kind === "idle" && row.lastActivityAt === NO_TIME,
	};
}

/** What a session's agent thing and its reported turns say; each null while not read, or where the reader may not. */
type Fed = Pick<SessionFacts, "conversations" | "subagents" | "rows"> & { readonly main: string | null };

const NOT_FED: Fed = { conversations: null, subagents: null, rows: null, main: null };

/** Session `session`'s agent thing as the model takes it. */
function useAgentFacts(session: SessionId): Omit<Fed, "rows"> {
	const hold = useSessionAgent(session, AGENT);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const conversations = data?.conversations.rows;
	const subagents = data?.subagents.rows;
	const main = data?.main ?? null;
	return useMemo(
		() => ({
			conversations: conversations?.map(conversationOf) ?? null,
			subagents: subagents?.map(conversationOf) ?? null,
			main,
		}),
		[conversations, subagents, main],
	);
}

/** A session's row facts as the model takes them. */
function rowFacts(
	session: string,
	name: string,
	project: SessionFacts["project"],
	attention: SessionFacts["attention"],
	summary: SessionSummary | null,
	fed: Fed,
): SessionFacts {
	return {
		session,
		name,
		project,
		attention,
		run: summary?.run ?? "idle",
		working: summary?.busy ?? 0,
		reason: summary?.reason ?? null,
		answered: (summary?.answeredAt ?? 0) > 0,
		main: fed.main ?? summary?.main ?? ROOT_MAIN,
		conversations: fed.conversations,
		subagents: fed.subagents,
		rows: fed.rows,
	};
}

/** What a read came to: its facts, or why there are none. */
export type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T };

/** One session alone, with all its kept turns: the pane's. */
export function useSessionFacts(session: SessionId): Read<SessionFacts> {
	const hold = useWorkspace(session, INFO_ACTIVITY);
	const agent = useAgentFacts(session);
	const graph = useHeld(SessionGraph, { session }, TURNS);
	const rows: readonly TurnRow[] | null = graph.kind === "ready" ? graph.held.data.turns : null;
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const name = data?.info.name;
	const activity = data?.activity;
	const failure =
		hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? "Not available.") : undefined;
	return useMemo((): Read<SessionFacts> => {
		if (failure !== undefined) return { kind: "failed", error: failure };
		if (name === undefined || activity === undefined) return { kind: "loading" };
		// Cast: the things layer checks a session's summary against its kind's, `SessionSummary`.
		const summary = activity.summary as SessionSummary | null;
		return { kind: "ready", value: rowFacts(session, name, null, activity.attention, summary, { ...agent, rows }) };
	}, [failure, name, activity, session, agent, rows]);
}

/** What the sessions' feeds told, by session: one object per change. */
class Feeds {
	#told: ReadonlyMap<string, Fed> = new Map();
	readonly #listeners = new Set<() => void>();

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly told = (): ReadonlyMap<string, Fed> => this.#told;

	tell(session: string, fed: Fed | undefined): void {
		const next = new Map(this.#told);
		if (fed === undefined) next.delete(session);
		else next.set(session, fed);
		this.#told = next;
		for (const changed of this.#listeners) changed();
	}
}

/** Holds one session's agent thing and newest turns for the overview, and tells `feeds`; draws nothing. */
function SessionFeed({ session, feeds }: { readonly session: SessionId; readonly feeds: Feeds }) {
	const agent = useAgentFacts(session);
	const graph = useHeld(SessionGraph, { session }, LATEST);
	const rows: readonly TurnRow[] | null = graph.kind === "ready" ? graph.held.data.latest : null;
	useEffect(() => feeds.tell(session, { ...agent, rows }), [feeds, session, agent, rows]);
	useEffect(() => () => feeds.tell(session, undefined), [feeds, session]);
	return null;
}

/** The overview's sessions, newest first, and whether more were left out. */
export type Overview = { readonly sessions: readonly SessionFacts[]; readonly more: boolean };

/**
 * Every session touched lately or at work, `SESSIONS_MAX` at most, each with its newest turn: the app's. `feeds` is to
 * be rendered by the caller: one holder per session, drawing nothing.
 */
export function useOverview(): { readonly read: Read<Overview>; readonly feeds: React.ReactNode } {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const piId = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const list = useSelection(RecentSessions, { workspace: PI_WORKSPACE, screen: GraphApp });
	const all: readonly SelectionRow<WorkspaceId>[] | undefined = list.kind === "ready" ? list.rows : undefined;
	const more = list.kind === "ready" && (list.moreAfter || list.rows.length > SESSIONS_MAX);
	const rows = useMemo(() => all?.slice(0, SESSIONS_MAX), [all]);
	const parents = useMemo(() => [...new Set(rows?.map((row) => row.parent) ?? [])], [rows]);
	const names = useTargetNames({ workspaces: parents });
	const [feeds] = useState(() => new Feeds());
	const told = useSyncExternalStore(feeds.subscribe, feeds.told, feeds.told);
	const failure =
		list.kind === "failed" ? list.error : list.kind === "unavailable" ? (list.why ?? "Not available.") : undefined;
	const read = useMemo((): Read<Overview> => {
		if (failure !== undefined) return { kind: "failed", error: failure };
		// Pi's own id says which sessions sit right under it: none is drawn before it is known.
		if (rows === undefined || (piId === undefined && pi.kind === "loading")) return { kind: "loading" };
		const sessions = rows.map((row) => {
			const project =
				row.parent === piId ? null : { id: row.parent, name: names.workspaces.get(row.parent)?.name ?? "…" };
			// Cast: the things layer checks a session's summary against its kind's, `SessionSummary`.
			const summary = row.summary as SessionSummary | null;
			return rowFacts(row.row, row.name, project, row.attention, summary, told.get(row.row) ?? NOT_FED);
		});
		return { kind: "ready", value: { sessions, more } };
	}, [failure, rows, piId, pi.kind, names, told, more]);
	const holders = useMemo(
		() => rows?.map((row) => <SessionFeed feeds={feeds} key={row.row} session={sessionOf(row.row)} />) ?? null,
		[rows, feeds],
	);
	return { read, feeds: holders };
}
