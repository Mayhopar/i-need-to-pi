// The pane beside a session's chat in Coding, on its right: the graph without leaving the conversation. Its switch
// says what it draws: this session alone (its last turns with their tool calls and its subagents), or every recent
// session as the full-screen graph shows them; the choice is kept in the browser. A double-click on a subagent, or on
// a call of its, opens that subagent's tab; on another session's card, that session, with this pane beside it.
// While it shows it tells the title bar's button how to close it (door.ts).

import { SegmentedControl } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useLinks } from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { type SidePartProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { type PaneScope, scopeOf, sides } from "./door.ts";
import { useOverview, useSessionFacts } from "./feeds.tsx";
import { GraphView, type NodeAction } from "./graph.tsx";
import { GraphIcon } from "./icons.tsx";
import { buildGraph, type GraphNode } from "./model.ts";
import { APP_TURNS, PANE_TURNS, SESSIONS_MAX } from "./own.ts";
import { GraphPane } from "./own.web.ts";

const ONE = { root: "session", turns: PANE_TURNS } as const;
const ALL = { root: "agents", turns: APP_TURNS } as const;

/** Where the scope is kept: the browser's storage, for every session's pane. */
const KEY = "local.graph.pane-scope";

function keptScope(): PaneScope {
	try {
		return scopeOf(localStorage.getItem(KEY));
	} catch {
		return "session";
	}
}

/** The pane (see the file's head). */
export function GraphPaneView({ session }: SidePartProps<undefined>) {
	const [scope, setScope] = useState(keptScope);
	const choose = (next: PaneScope) => {
		setScope(next);
		try {
			localStorage.setItem(KEY, next);
		} catch {
			// No storage: the choice lasts as long as the pane.
		}
	};
	useShown();
	const toolbar = (
		<SegmentedControl.Root<PaneScope>
			aria-label="What the graph shows"
			data-graph-scope={scope}
			density="compact"
			onValueChange={([next]) => {
				// A press on the one chosen gives none: it stays.
				if (next !== undefined) choose(next);
			}}
			value={[scope]}
		>
			<SegmentedControl.Item value="session">This session</SegmentedControl.Item>
			<SegmentedControl.Item value="all">All sessions</SegmentedControl.Item>
		</SegmentedControl.Root>
	);
	return scope === "all" ? (
		<AllSessions session={session} toolbar={toolbar} />
	) : (
		<ThisSession session={session} toolbar={toolbar} />
	);
}

/** Tells the button this pane shows, and how to close it: its own tab among the area's, known by its icon. */
function useShown(): void {
	const tabs = useSessionTabs();
	const close = useEffectEvent(() => {
		const own = tabs?.views.filter((view) => view.kind === "part" && view.icon === GraphIcon) ?? [];
		tabs?.close(own.map((view) => view.pane));
	});
	const inArea = tabs !== undefined;
	useEffect(() => (inArea ? sides.shown(() => close()) : undefined), [inArea]);
}

/** What a card of this session offers: a subagent's (or its call's) the subagent's tab, where the host has tabs. */
function useOwnActions(): (node: GraphNode) => readonly NodeAction[] {
	const open = useOpenConversation();
	return useCallback(
		(node: GraphNode): readonly NodeAction[] => {
			const { conversation } = node;
			if (conversation === null || open === undefined) return NONE;
			// Cast: a node's conversation is its subagent's key, as the agent thing listed it.
			return [{ label: "Open subagent", run: () => open(conversation as ConversationKey) }];
		},
		[open],
	);
}

const NONE: readonly NodeAction[] = [];

function ThisSession({ session, toolbar }: { readonly session: SessionId; readonly toolbar: ReactNode }) {
	const read = useSessionFacts(session);
	const nodes = useMemo(() => (read.kind === "ready" ? buildGraph([read.value], ONE) : null), [read]);
	return (
		<GraphView
			actionsOf={useOwnActions()}
			compact
			empty="This session has not worked yet."
			error={read.kind === "failed" ? read.error : null}
			nodes={nodes}
			toolbar={toolbar}
		/>
	);
}

function AllSessions({ session, toolbar }: { readonly session: SessionId; readonly toolbar: ReactNode }) {
	const { read, feeds } = useOverview();
	const links = useLinks();
	const own = useOwnActions();
	const nodes = useMemo(
		() =>
			read.kind !== "ready" ? null : read.value.sessions.length === 0 ? [] : buildGraph(read.value.sessions, ALL),
		[read],
	);
	const actionsOf = useCallback(
		(node: GraphNode): readonly NodeAction[] => {
			if (node.session === null) return NONE;
			if (node.session === session) return own(node);
			// Cast: a node's session is its Selection row's id, as the World gave it.
			const workspace = node.session as WorkspaceId;
			// That session in Coding, this pane beside it: the graph goes along.
			const piece = ["~side", GraphPane.part];
			return [
				{
					label: "Open session",
					run: () => links.open({ kind: "workspace", workspace }, { kind: "piece", piece }),
				},
			];
		},
		[session, own, links],
	);
	return (
		<>
			{feeds}
			<GraphView
				actionsOf={actionsOf}
				compact
				empty="No agent was at work in the last 12 hours."
				error={read.kind === "failed" ? read.error : null}
				nodes={nodes}
				note={read.kind === "ready" && read.value.more ? `The ${SESSIONS_MAX} most recent sessions` : undefined}
				toolbar={toolbar}
			/>
		</>
	);
}
