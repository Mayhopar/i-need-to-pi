// Where each node goes: a tidy tree read left to right, a parent centered on the children that show, long runs of
// tool calls folded into one "+N earlier steps" card, finished turns and subagents collapsed. And the view over it:
// zooming about a point, fitting. The algorithm is bb's Agent Graph's (MIT, Nathan Colgate), on this graph's kinds.
// Pure: graph.tsx draws what this answers.

import { type GraphNode, isActive, type NodeStatus } from "./model.ts";

export const NODE_WIDTH = 240;
export const NODE_HEIGHT = 56;
export const COLUMN_GAP = 64;
export const ROW_GAP = 12;

/** A node with its place. */
export type LaidOutNode = {
	readonly node: GraphNode;
	readonly x: number;
	y: number;
	readonly depth: number;
	/** How many children it has, a fold counted as one. */
	readonly childCount: number;
	readonly collapsed: boolean;
	/** What a collapsed node hides, by status. */
	readonly hidden: Partial<Record<NodeStatus, number>>;
};

/** A line from a parent to a child. */
export type Edge = { readonly id: string; readonly from: LaidOutNode; readonly to: LaidOutNode };

/** The whole picture, in its own pixels. */
export type Layout = {
	readonly nodes: readonly LaidOutNode[];
	readonly edges: readonly Edge[];
	readonly width: number;
	readonly height: number;
};

/** How many tool calls show under a parent before the older ones fold away. */
export const FOLD_AFTER = 8;
/** A fold's id: its parent's with this. */
export const FOLD_SUFFIX = "::fold";
/** The override that unfolds a parent's calls: its id with this. */
export const UNFOLD_SUFFIX = "::all";

/** Each parent's children in their order (null: the roots). A node whose parent is missing is a root. */
export function childrenIndex(nodes: readonly GraphNode[]): Map<string | null, GraphNode[]> {
	const ids = new Set(nodes.map((node) => node.id));
	const index = new Map<string | null, GraphNode[]>();
	for (const node of nodes) {
		const parent = node.parentId !== null && ids.has(node.parentId) ? node.parentId : null;
		const list = index.get(parent) ?? [];
		list.push(node);
		index.set(parent, list);
	}
	return index;
}

/**
 * Whether `node` starts collapsed: a finished turn but its session's newest, and a finished subagent, so the graph
 * opens on what is happening now.
 */
export function defaultCollapsed(node: GraphNode, siblings: readonly GraphNode[], childCount: number): boolean {
	if (childCount === 0 || isActive(node.status)) return false;
	if (node.kind === "turn") return siblings.findLast((sibling) => sibling.kind === "turn")?.id !== node.id;
	return node.kind === "subagent";
}

/** `kids` with all but the newest `FOLD_AFTER` finished tool calls as one fold, unless `parent` is unfolded. */
function foldKids(parent: GraphNode, kids: GraphNode[], overrides: ReadonlyMap<string, boolean>): GraphNode[] {
	if (overrides.get(parent.id + UNFOLD_SUFFIX) === true) return kids;
	const tools = kids.filter((kid) => kid.kind === "tool");
	const excess = tools.length - FOLD_AFTER;
	if (excess <= 1) return kids;
	const folded = new Set(
		tools
			.slice(0, excess)
			.filter((kid) => !isActive(kid.status))
			.map((kid) => kid.id),
	);
	if (folded.size <= 1) return kids;
	const first = kids.findIndex((kid) => folded.has(kid.id));
	const fold: GraphNode = {
		id: parent.id + FOLD_SUFFIX,
		parentId: parent.id,
		kind: "more",
		label: `+${folded.size} earlier steps`,
		sublabel: "Click to show",
		status: "done",
		session: parent.session,
		conversation: parent.conversation,
		startedAt: null,
		completedAt: null,
		input: null,
		output: null,
		meta: {},
		look: null,
	};
	const shown = kids.filter((kid) => !folded.has(kid.id));
	shown.splice(first, 0, fold);
	return shown;
}

/** Lays `nodes` out; `overrides` says which ids the person collapsed (true) or expanded, and which they unfolded. */
export function layoutGraph(nodes: readonly GraphNode[], overrides: ReadonlyMap<string, boolean>): Layout {
	const index = childrenIndex(nodes);
	const laid: LaidOutNode[] = [];
	const edges: Edge[] = [];
	let cursor = 0;
	let deepest = 0;

	const hide = (id: string, into: Partial<Record<NodeStatus, number>>) => {
		for (const child of index.get(id) ?? []) {
			into[child.status] = (into[child.status] ?? 0) + 1;
			hide(child.id, into);
		}
	};

	const place = (node: GraphNode, depth: number, siblings: readonly GraphNode[]): LaidOutNode => {
		deepest = Math.max(deepest, depth);
		const kids = foldKids(node, index.get(node.id) ?? [], overrides);
		const collapsed = overrides.get(node.id) ?? defaultCollapsed(node, siblings, kids.length);
		const entry: LaidOutNode = {
			node,
			x: depth * (NODE_WIDTH + COLUMN_GAP),
			y: 0,
			depth,
			childCount: kids.length,
			collapsed,
			hidden: {},
		};
		laid.push(entry);
		if (kids.length === 0 || collapsed) {
			if (collapsed) hide(node.id, entry.hidden);
			entry.y = cursor;
			cursor += NODE_HEIGHT + ROW_GAP;
			return entry;
		}
		const placed = kids.map((kid) => place(kid, depth + 1, kids));
		entry.y = ((placed[0]?.y ?? 0) + (placed.at(-1)?.y ?? 0)) / 2;
		for (const child of placed) edges.push({ id: `${node.id}->${child.node.id}`, from: entry, to: child });
		return entry;
	};

	const roots = index.get(null) ?? [];
	for (const root of roots) {
		place(root, 0, roots);
		cursor += ROW_GAP * 2;
	}
	return {
		nodes: laid,
		edges,
		width: (deepest + 1) * (NODE_WIDTH + COLUMN_GAP) - COLUMN_GAP,
		height: Math.max(cursor - ROW_GAP * 3, NODE_HEIGHT),
	};
}

/** The active nodes of `nodes` with the ancestors leading to them. */
export function filterActive(nodes: readonly GraphNode[]): GraphNode[] {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const keep = new Set<string>();
	for (const node of nodes) {
		if (!isActive(node.status)) continue;
		let current: GraphNode | undefined = node;
		while (current !== undefined && !keep.has(current.id)) {
			keep.add(current.id);
			current = current.parentId === null ? undefined : byId.get(current.parentId);
		}
	}
	return nodes.filter((node) => keep.has(node.id));
}

/** The agents at work: running sessions and subagents, by id. Counted before the layout, so no fold changes it. */
export function runningAgents(nodes: readonly GraphNode[]): Set<string> {
	return new Set(
		nodes
			.filter((node) => (node.kind === "session" || node.kind === "subagent") && node.status === "running")
			.map((node) => node.id),
	);
}

/** How many nodes have each status, the structure (the root, projects, folds) left out. */
export function countStatuses(nodes: readonly GraphNode[]): Partial<Record<NodeStatus, number>> {
	const counts: Partial<Record<NodeStatus, number>> = {};
	for (const node of nodes) {
		if (node.kind === "root" || node.kind === "project" || node.kind === "more") continue;
		counts[node.status] = (counts[node.status] ?? 0) + 1;
	}
	return counts;
}

/** Where the picture stands in its frame: its origin's place and its scale. */
export type View = { readonly x: number; readonly y: number; readonly scale: number };

export const SCALE_MIN = 0.2;
export const SCALE_MAX = 2.5;

/** `view` zoomed by `factor` about the frame's point (`cx`, `cy`), which stays where it is. */
export function zoomAt(view: View, factor: number, cx: number, cy: number): View {
	const scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, view.scale * factor));
	const ratio = scale / view.scale;
	return { scale, x: cx - (cx - view.x) * ratio, y: cy - (cy - view.y) * ratio };
}

/** The room kept around a fitted picture: at its sides, above it for the toolbar and below it for the legend. */
const FIT_PAD = 32;
const FIT_TOP = 56;
const FIT_FOOT = 56;

/**
 * The view that shows a picture of `size` in `frame`: whole and centered where it fits at `least` scale or more (never
 * above 1); else at `least`, framing `focus` (a node's corner: the newest running work) with its card's end inside, so
 * its ancestors stay in view to its left. `room`: what the bars over the frame take at its top and its foot.
 */
export function fitView(
	size: { readonly width: number; readonly height: number },
	frame: { readonly width: number; readonly height: number },
	focus: { readonly x: number; readonly y: number } | null,
	least: number,
	room: { readonly top: number; readonly foot: number } = { top: FIT_TOP, foot: FIT_FOOT },
): View {
	const { top } = room;
	const roomX = frame.width - FIT_PAD * 2;
	const roomY = Math.max(NODE_HEIGHT, frame.height - top - room.foot);
	const scale = Math.min(1, Math.max(least, Math.min(roomX / size.width, roomY / size.height)));
	const fitsX = size.width * scale <= roomX;
	const fitsY = size.height * scale <= roomY;
	const at = focus ?? { x: 0, y: 0 };
	return {
		scale,
		x: fitsX
			? (frame.width - size.width * scale) / 2
			: Math.min(FIT_PAD, frame.width - FIT_PAD - (at.x + NODE_WIDTH) * scale),
		y: fitsY
			? top + (roomY - size.height * scale) / 2
			: Math.min(top, top + roomY / 2 - (at.y + NODE_HEIGHT / 2) * scale),
	};
}

/** The view that puts node corner `at` in the middle of `frame`, at `view`'s scale or 0.8, whichever is more. */
export function centerOn(
	view: View,
	frame: { readonly width: number; readonly height: number },
	at: { readonly x: number; readonly y: number },
): View {
	const scale = Math.max(view.scale, 0.8);
	return {
		scale,
		x: frame.width / 2 - (at.x + NODE_WIDTH / 2) * scale,
		y: frame.height / 2 - (at.y + NODE_HEIGHT / 2) * scale,
	};
}
