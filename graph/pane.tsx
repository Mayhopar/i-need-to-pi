// The pane beside a session in Coding: that session's graph alone, its last turns with their tool calls and its
// subagents. A double-click on a subagent, or on a call of its, opens that subagent's tab where the host has tabs.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type SidePartProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useMemo } from "react";
import { useSessionFacts } from "./feeds.tsx";
import { GraphView, type NodeAction } from "./graph.tsx";
import { buildGraph, type GraphNode } from "./model.ts";
import { PANE_TURNS } from "./own.ts";

const SCOPE = { root: "session", turns: PANE_TURNS } as const;

/** The pane (see the file's head). */
export function GraphPaneView({ session }: SidePartProps<undefined>) {
	const read = useSessionFacts(session);
	const open = useOpenConversation();
	const nodes = useMemo(() => (read.kind === "ready" ? buildGraph([read.value], SCOPE) : null), [read]);
	const actionsOf = useCallback(
		(node: GraphNode): readonly NodeAction[] => {
			const { conversation } = node;
			if (conversation === null || open === undefined) return [];
			// Cast: a node's conversation is its subagent's key, as the agent thing listed it.
			return [{ label: "Open subagent", run: () => open(conversation as ConversationKey) }];
		},
		[open],
	);
	return (
		<GraphView
			actionsOf={actionsOf}
			compact
			empty="This session has not worked yet."
			error={read.kind === "failed" ? read.error : null}
			nodes={nodes}
		/>
	);
}
