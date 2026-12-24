// The app "Agent Graph": every session touched lately or at work as one graph, and the session picked from it whole
// beside the graph (Coding's own session frame), so a person talks to an agent while watching the others. The session
// beside is the address's focus: a double-click moves there within this app, Back comes back, a reload keeps it.

import { Button } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type AppProps, useLinks, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { useCallback, useMemo } from "react";
import { useOverview } from "./feeds.tsx";
import styles from "./graph.module.css";
import { GraphView, type NodeAction } from "./graph.tsx";
import { buildGraph, type GraphNode } from "./model.ts";
import { APP_TURNS, SESSIONS_MAX } from "./own.ts";
import { GraphApp } from "./own.web.ts";

const SCOPE = { root: "agents", turns: APP_TURNS } as const;

/** A move that stays in this app, also to a place that opens with another (Pi opens with Coding). */
const HERE = { kind: "app", app: GraphApp } as const;

/** The app (see the file's head). */
export function GraphAppView({ path, focus }: AppProps) {
	const links = useLinks();
	const narrow = useNarrowViewport();
	const { read, feeds } = useOverview();
	// The session beside the graph: the address's focus where it is a session; on a phone a session opens in Coding.
	const shown =
		focus?.kind === "workspace" && path.at(-1)?.kind === SessionWorkspace.name ? focus.workspace : undefined;
	const beside = narrow ? undefined : shown;
	const top = path[0]?.workspace;
	// No session: nothing to draw, and the view says so (a lone "Agents" card would say nothing).
	const nodes = useMemo(
		() =>
			read.kind !== "ready" ? null : read.value.sessions.length === 0 ? [] : buildGraph(read.value.sessions, SCOPE),
		[read],
	);
	const actionsOf = useCallback(
		(node: GraphNode): readonly NodeAction[] => {
			if (node.session === null) return [];
			// Cast: a node's session is its Selection row's id, as the World gave it.
			const workspace = node.session as WorkspaceId;
			const target = { kind: "workspace", workspace } as const;
			const inCoding = { label: "Open in Coding", run: () => links.open(target, { kind: "app", app: CodingApp }) };
			return narrow || workspace === beside
				? [inCoding]
				: [{ label: "Open beside", run: () => links.open(target, HERE) }, inCoding];
		},
		[links, narrow, beside],
	);
	return (
		<div className={styles.split} data-graph-app="">
			<TitleBarTitle title="Agent Graph" />
			{feeds}
			<GraphView
				actionsOf={actionsOf}
				compact={false}
				empty="No agent was at work in the last 12 hours."
				error={read.kind === "failed" ? read.error : null}
				focusAtStart
				nodes={nodes}
				note={read.kind === "ready" && read.value.more ? `The ${SESSIONS_MAX} most recent sessions` : undefined}
				toolbar={
					beside === undefined || top === undefined ? null : (
						<Button
							data-graph-close-side=""
							density="compact"
							hierarchy="secondary"
							onClick={() => links.open({ kind: "workspace", workspace: top }, HERE)}
						>
							Close chat
						</Button>
					)
				}
			/>
			{beside === undefined ? null : (
				<div data-graph-side="">
					<SessionFrame key={beside} session={sessionOf(beside)} />
				</div>
			)}
		</div>
	);
}
