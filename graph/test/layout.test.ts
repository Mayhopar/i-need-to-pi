import assert from "node:assert/strict";
import { it } from "node:test";
import {
	countStatuses,
	defaultCollapsed,
	FOLD_AFTER,
	FOLD_SUFFIX,
	filterActive,
	fitView,
	layoutGraph,
	NODE_HEIGHT,
	NODE_WIDTH,
	runningAgents,
	UNFOLD_SUFFIX,
	zoomAt,
} from "../layout.ts";
import type { GraphNode } from "../model.ts";

function node(id: string, parentId: string | null, extra: Partial<GraphNode> = {}): GraphNode {
	return {
		id,
		parentId,
		kind: "tool",
		label: id,
		sublabel: null,
		status: "done",
		session: "s",
		conversation: null,
		startedAt: null,
		completedAt: null,
		input: null,
		output: null,
		meta: {},
		look: null,
		...extra,
	};
}

it("centers a parent on its children, left to right", () => {
	const layout = layoutGraph([node("root", null, { kind: "root" }), node("a", "root"), node("b", "root")], new Map());
	const [root, a, b] = layout.nodes;
	assert.equal(root?.x, 0);
	assert.ok((a?.x ?? 0) > 0);
	assert.equal(root?.y, ((a?.y ?? 0) + (b?.y ?? 0)) / 2);
	assert.equal(layout.edges.length, 2);
});

it("folds older tool calls into one expandable node", () => {
	const tools = Array.from({ length: FOLD_AFTER + 5 }, (_, at) => node(`t${at}`, "turn"));
	const nodes = [node("turn", null, { kind: "turn", status: "running" }), ...tools];
	const folded = layoutGraph(nodes, new Map());
	const placeholder = folded.nodes.find((item) => item.node.id === `turn${FOLD_SUFFIX}`);
	assert.equal(placeholder?.node.label, "+5 earlier steps");
	assert.equal(folded.nodes.length, 1 + FOLD_AFTER + 1);
	const unfolded = layoutGraph(nodes, new Map([[`turn${UNFOLD_SUFFIX}`, true]]));
	assert.equal(unfolded.nodes.length, nodes.length);
});

it("never folds a call still running", () => {
	const tools = Array.from({ length: FOLD_AFTER + 3 }, (_, at) =>
		node(`t${at}`, "turn", at === 0 ? { status: "running" } : {}),
	);
	const folded = layoutGraph([node("turn", null, { kind: "turn", status: "running" }), ...tools], new Map());
	assert.ok(folded.nodes.some((item) => item.node.id === "t0"));
	assert.equal(folded.nodes.find((item) => item.node.kind === "more")?.node.label, "+2 earlier steps");
});

it("collapses finished turns except the newest, and finished subagents, never active ones", () => {
	const t1 = node("t1", "s", { kind: "turn" });
	const t2 = node("t2", "s", { kind: "turn" });
	assert.equal(defaultCollapsed(t1, [t1, t2], 3), true);
	assert.equal(defaultCollapsed(t2, [t1, t2], 3), false);
	assert.equal(defaultCollapsed({ ...t1, status: "running" }, [t1, t2], 3), false);
	assert.equal(defaultCollapsed(t1, [t1, t2], 0), false);
	const agent = node("a", "t2", { kind: "subagent" });
	assert.equal(defaultCollapsed(agent, [agent], 2), true);
	assert.equal(defaultCollapsed({ ...agent, status: "queued" }, [agent], 2), false);
	const session = node("s", null, { kind: "session" });
	assert.equal(defaultCollapsed(session, [session], 2), false);
});

it("says what a collapsed node hides", () => {
	const layout = layoutGraph(
		[
			node("s", null, { kind: "session" }),
			node("t1", "s", { kind: "turn" }),
			node("a", "t1", { status: "error" }),
			node("b", "t1"),
			node("t2", "s", { kind: "turn" }),
		],
		new Map(),
	);
	const t1 = layout.nodes.find((item) => item.node.id === "t1");
	assert.equal(t1?.collapsed, true);
	assert.deepEqual(t1?.hidden, { error: 1, done: 1 });
	assert.equal(layout.nodes.length, 3);
});

it("active only keeps running work and its ancestors", () => {
	const kept = filterActive([
		node("root", null, { kind: "root" }),
		node("idle", "root"),
		node("busy", "root", { kind: "session" }),
		node("tool", "busy", { status: "running" }),
	]);
	assert.deepEqual(
		kept.map((each) => each.id),
		["root", "busy", "tool"],
	);
});

it("counts statuses without the structure, and the agents at work", () => {
	const nodes = [
		node("root", null, { kind: "root", status: "running" }),
		node("p", "root", { kind: "project", status: "running" }),
		node("s", "p", { kind: "session", status: "running" }),
		node("t", "s", { kind: "turn", status: "running" }),
		node("c", "t", { status: "running" }),
		node("a", "t", { kind: "subagent", status: "running" }),
		node("d", "t", { kind: "subagent" }),
	];
	assert.deepEqual(countStatuses(nodes), { running: 4, done: 1 });
	assert.deepEqual([...runningAgents(nodes)], ["s", "a"]);
});

it("zooms about a point and within its bounds", () => {
	const view = zoomAt({ x: 0, y: 0, scale: 1 }, 2, 100, 50);
	assert.deepEqual(view, { x: -100, y: -50, scale: 2 });
	assert.equal(zoomAt(view, 10, 0, 0).scale, 2.5);
	assert.equal(zoomAt(view, 0.001, 0, 0).scale, 0.2);
});

it("fits a small graph in the middle, and frames the focus of a big one", () => {
	const small = fitView({ width: 400, height: 100 }, { width: 1000, height: 600 }, null, 0.6);
	assert.equal(small.scale, 1);
	assert.equal(small.x, 300);
	// Bars taller than usual (a pane's toolbar on two rows) leave the picture clear of them.
	const under = fitView({ width: 400, height: 100 }, { width: 1000, height: 600 }, null, 0.6, { top: 120, foot: 80 });
	assert.ok(under.y >= 120 && under.y + 100 <= 600 - 80);
	const focus = { x: 3000, y: 2000 };
	const big = fitView({ width: 4000, height: 3000 }, { width: 1000, height: 600 }, focus, 0.6);
	assert.equal(big.scale, 0.6);
	// The focus's card ends inside the view, its ancestors to the left.
	assert.ok((focus.x + NODE_WIDTH) * big.scale + big.x <= 1000);
	assert.ok((focus.y + NODE_HEIGHT / 2) * big.scale + big.y > 0);
	assert.ok((focus.y + NODE_HEIGHT / 2) * big.scale + big.y < 600);
});
