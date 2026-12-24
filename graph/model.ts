// The graph's nodes, built from what the page holds of each session: its row (name, place, attention, run), its agent
// thing's conversations and subagents, and the turns its worker reported (turns.ts). Pure: the page gathers the facts
// (feeds.tsx), this says what to draw; layout.ts places it.

import type { Step, Turn } from "./turns.ts";

/** What a node is. `more` stands for calls not drawn: folded by the layout, or not kept by the worker. */
export type NodeKind = "root" | "project" | "session" | "turn" | "tool" | "subagent" | "more";

/** A node's status: the one thing its color says. */
export type NodeStatus = "running" | "waiting" | "queued" | "done" | "error" | "interrupted" | "idle";

/** What a tool call does, for its icon. */
export type ToolLook = "shell" | "edit" | "read" | "web" | "script" | "agent" | "tool";

/** One node of the graph. */
export type GraphNode = {
	readonly id: string;
	readonly parentId: string | null;
	readonly kind: NodeKind;
	readonly label: string;
	readonly sublabel: string | null;
	readonly status: NodeStatus;
	/** The session it belongs to (what a double-click opens); none for the root and a project. */
	readonly session: string | null;
	/** The subagent's conversation it is or belongs to; none for the main conversation's nodes. */
	readonly conversation: string | null;
	readonly startedAt: number | null;
	readonly completedAt: number | null;
	/** A turn's prompt, a call's arguments, a subagent's task. */
	readonly input: string | null;
	/** A turn's newest reply, a call's result, a subagent's newest words. */
	readonly output: string | null;
	/** More to say in the details, by its name. */
	readonly meta: Readonly<Record<string, string>>;
	/** A tool call's look. */
	readonly look: ToolLook | null;
};

/** A conversation's run as the agent thing reports it. */
export type RunFacts =
	| {
			readonly kind: "busy";
			readonly startedAt: number | null;
			readonly step: "thinking" | "tools" | "compacting" | "working" | null;
			/** The tools running now. */
			readonly tools: readonly string[];
	  }
	| { readonly kind: "failed"; readonly reason: string }
	| { readonly kind: "stopped" }
	| { readonly kind: "idle" };

/** One conversation of a session as the agent thing lists it. */
export type ConversationFacts = {
	readonly conversation: string;
	readonly name: string;
	readonly run: RunFacts;
	/** Its newest entry's time; 0: none yet. */
	readonly lastActivityAt: number;
	/** At rest with no activity yet: a subagent about to start. */
	readonly starting: boolean;
};

/** One reported turn: its conversation, when that began, the conversation that spawned it ("": none), the turn. */
export type TurnRow = {
	readonly conversation: string;
	readonly began: number;
	readonly owner: string;
	readonly turn: Turn;
};

/** What the page holds of one session. */
export type SessionFacts = {
	readonly session: string;
	readonly name: string;
	/** The workspace it lives in; null: right under Pi. */
	readonly project: { readonly id: string; readonly name: string } | null;
	readonly attention: "none" | "working" | "needs-you" | "failed";
	/** Its main conversation's run, from its row. */
	readonly run: "idle" | "busy" | "failed" | "stopped";
	/** How many of its conversations work now (a subagent's counts while the main one rests). */
	readonly working: number;
	/** Whether it answered since its viewer last read it. */
	readonly unread: boolean;
	/** A failure's or a stop's reason. */
	readonly reason: string | null;
	/** Whether it ever answered. */
	readonly answered: boolean;
	/** Its main conversation's key. */
	readonly main: string;
	/** The agent thing's conversations, the main one among them; null: not read. */
	readonly conversations: readonly ConversationFacts[] | null;
	/** The subagents not archived; null: not read. */
	readonly subagents: readonly ConversationFacts[] | null;
	/** The reported turns; null: not read, or none reported. */
	readonly rows: readonly TurnRow[] | null;
};

/** What to build: all sessions under Agents and their projects, or one session as the root; how many turns of each. */
export type Scope = { readonly root: "agents" | "session"; readonly turns: number };

const ACTIVE: ReadonlySet<NodeStatus> = new Set(["running", "waiting", "queued"]);

/** Whether `status` is work going on or waiting to. */
export function isActive(status: NodeStatus): boolean {
	return ACTIVE.has(status);
}

/** What tool `name` does, by its name. */
export function lookOf(name: string): ToolLook {
	const short = name.toLowerCase();
	if (short === "codemode") return "script";
	if (/subagent/.test(short)) return "agent";
	if (short.includes("__")) return "tool";
	if (/bash|shell|terminal|exec/.test(short)) return "shell";
	if (/edit|write|patch/.test(short)) return "edit";
	if (/web|fetch|browse|http/.test(short)) return "web";
	if (/read|grep|glob|find|search|^ls$|list/.test(short)) return "read";
	return "tool";
}

/** A tool's name as a card says it: its last part where it is namespaced (`pi__canvas__board__make`: make). */
function toolLabel(name: string): string {
	return name.includes("__") ? (name.split("__").at(-1) ?? name) : name;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a busy run does now, in words. */
function stepWords(run: RunFacts): string | null {
	if (run.kind !== "busy") return null;
	switch (run.step) {
		case "thinking":
			return "Thinking";
		case "compacting":
			return "Compacting context";
		case "tools":
			return run.tools.length === 0 ? "Running tools" : `Running ${run.tools.map(toolLabel).join(", ")}`;
		default:
			return "Working";
	}
}

/**
 * A conversation's turn's status: its run's while it says something; at rest, how the turn ended, a turn left with a
 * call that never got its result being interrupted (a Stop, a crash) whatever else is known.
 */
function runStatus(run: RunFacts, turn: Pick<Turn, "outcome" | "steps"> | null): NodeStatus {
	switch (run.kind) {
		case "busy":
			return "running";
		case "failed":
			return "error";
		case "stopped":
			return "interrupted";
		case "idle":
			if (turn?.outcome === "failed") return "error";
			if (turn?.outcome === "stopped") return "interrupted";
			return turn?.steps.some((step) => step.endedAt === null) === true ? "interrupted" : "done";
	}
}

/**
 * A session's status: at work; else failed or stopped; else needing its viewer, where it answered and they have not
 * read it (Pi's own unread, the one thing its server knows of "waiting for you"); else done, or idle before its first
 * answer.
 */
function sessionStatus(facts: SessionFacts): NodeStatus {
	// Pi 1.10 sets this attention on no session; where a later one does, it says more than a run under way.
	if (facts.attention === "needs-you") return "waiting";
	if (facts.working > 0 || facts.run === "busy") return "running";
	if (facts.run === "failed") return "error";
	if (facts.run === "stopped") return "interrupted";
	if (facts.unread) return "waiting";
	return facts.answered ? "done" : "idle";
}

/** The status of a group: its most pressing child's, as far as it is work going on. */
function groupStatus(children: readonly NodeStatus[]): NodeStatus {
	if (children.includes("running")) return "running";
	if (children.includes("waiting")) return "waiting";
	return "idle";
}

const NO_META: Readonly<Record<string, string>> = {};

/** Whose a call's node is: its session, and its subagent's conversation (null: the main one's). */
type Of = { readonly session: string; readonly conversation: string | null };

/** A node with nothing but what every node has. */
function node(
	id: string,
	parentId: string | null,
	kind: NodeKind,
	label: string,
	status: NodeStatus,
	extra: Partial<GraphNode> = {},
): GraphNode {
	return {
		id,
		parentId,
		kind,
		label,
		sublabel: null,
		status,
		session: null,
		conversation: null,
		startedAt: null,
		completedAt: null,
		input: null,
		output: null,
		meta: NO_META,
		look: null,
		...extra,
	};
}

/** The nodes of `turn`'s calls under `parent`: a count of the earlier ones not among them, then each call. */
function stepNodes(parent: string, prefix: string, of: Of, turn: Turn, running: boolean, into: GraphNode[]): void {
	if (turn.dropped > 0)
		into.push(
			node(
				`${parent}::dropped`,
				parent,
				"more",
				`+${count(turn.dropped, "earlier call", "earlier calls")}`,
				"done",
				{ ...of, sublabel: "Not shown here" },
			),
		);
	// A model may give two calls one id: each still has a node of its own.
	const seen = new Map<string, number>();
	for (const step of turn.steps) {
		const nth = (seen.get(step.id) ?? 0) + 1;
		seen.set(step.id, nth);
		into.push(
			stepNode(parent, nth === 1 ? `${prefix}:${step.id}` : `${prefix}:${step.id}#${nth}`, of, step, running),
		);
	}
}

/** One call's node: done or failed with its result, else running while its turn runs, else interrupted. */
function stepNode(parent: string, id: string, of: Of, step: Step, running: boolean): GraphNode {
	const status: NodeStatus =
		step.endedAt !== null ? (step.failed ? "error" : "done") : running ? "running" : "interrupted";
	const meta: Record<string, string> = {};
	if (step.tool !== toolLabel(step.tool)) meta.Tool = step.tool;
	if (step.nested > 0) meta["Calls inside"] = String(step.nested);
	return node(id, parent, "tool", toolLabel(step.tool), status, {
		...of,
		sublabel: step.summary ?? (step.nested > 0 ? count(step.nested, "call inside", "calls inside") : null),
		startedAt: step.startedAt,
		completedAt: step.endedAt,
		input: step.input,
		output: step.output,
		meta,
		look: lookOf(step.tool),
	});
}

/** The tools a busy run names, as running calls under `parent`: what shows of a run no turn was reported for. */
function liveNodes(parent: string, prefix: string, of: Of, run: RunFacts, into: GraphNode[]): void {
	if (run.kind !== "busy") return;
	run.tools.forEach((tool, at) => {
		into.push(
			node(`${prefix}:${at}`, parent, "tool", toolLabel(tool), "running", {
				...of,
				startedAt: run.startedAt,
				look: lookOf(tool),
				meta: tool === toolLabel(tool) ? NO_META : { Tool: tool },
			}),
		);
	});
}

/** A turn's second line: what its run does now, else how much it did. */
function turnSublabel(turn: Turn, run: RunFacts | null): string {
	const now = run === null ? null : stepWords(run);
	if (now !== null) return now;
	const calls = turn.dropped + turn.steps.length;
	return calls === 0 ? "No tool calls" : count(calls, "tool call", "tool calls");
}

/** The newest turn among `rows` of `conversation`. */
function newestTurn(rows: readonly TurnRow[], conversation: string): TurnRow | undefined {
	let newest: TurnRow | undefined;
	for (const row of rows)
		if (row.conversation === conversation && (newest === undefined || row.turn.turn > newest.turn.turn)) newest = row;
	return newest;
}

/** One session's nodes under `parent` (null: it is the root), into `into`; answers its status. */
function sessionNodes(facts: SessionFacts, parent: string | null, scope: Scope, into: GraphNode[]): NodeStatus {
	const { session } = facts;
	const id = `s:${session}`;
	const mainOf: Of = { session, conversation: null };
	const status = sessionStatus(facts);
	const rows = facts.rows ?? [];
	const subagents = facts.subagents ?? [];
	const working = subagents.filter((each) => each.run.kind === "busy").length;
	into.push(
		node(id, parent, "session", facts.name, status, {
			session,
			sublabel: working > 0 ? count(working, "subagent working", "subagents working") : null,
			meta: {
				...(facts.project === null ? {} : { Project: facts.project.name }),
				...(facts.reason === null ? {} : { Reason: facts.reason }),
			},
		}),
	);
	const mainRun: RunFacts =
		facts.conversations?.find((each) => each.conversation === facts.main)?.run ??
		(facts.run === "busy"
			? { kind: "busy", startedAt: null, step: null, tools: [] }
			: facts.run === "failed"
				? { kind: "failed", reason: facts.reason ?? "" }
				: { kind: facts.run });
	const turns = rows
		.filter((row) => row.conversation === facts.main)
		.map((row) => row.turn)
		.sort((a, b) => a.turn - b.turn)
		.slice(-scope.turns);

	// Each subagent's place: the shown turn that began last before it did; none: under the session, while it works.
	const under = new Map<string, ConversationFacts[]>();
	for (const subagent of subagents) {
		const active = subagent.run.kind === "busy" || subagent.starting;
		const began = newestTurn(rows, subagent.conversation)?.began || subagent.lastActivityAt || null;
		const home =
			began === null ? (active ? turns.at(-1) : undefined) : turns.findLast((turn) => turn.startedAt <= began);
		if (home === undefined && !active && turns.length > 0) continue;
		const at = home === undefined ? id : turnId(session, facts.main, home.turn);
		under.set(at, [...(under.get(at) ?? []), subagent]);
	}
	const subagentNodes = (at: string) => {
		for (const subagent of under.get(at) ?? []) subagentNode(facts, subagent, at, rows, into);
	};

	turns.forEach((turn, at) => {
		const newest = at === turns.length - 1;
		const own = turnId(session, facts.main, turn.turn);
		const byRun = runStatus(newest ? mainRun : { kind: "idle" }, turn);
		// A prompt's work goes on while a subagent it started works, also once the main agent rests.
		const waitsFor = (under.get(own) ?? []).filter((each) => each.run.kind === "busy" || each.starting).length;
		const turnStatus: NodeStatus = byRun !== "running" && waitsFor > 0 ? "running" : byRun;
		into.push(
			node(own, id, "turn", turnLabel(turn), turnStatus, {
				session,
				sublabel:
					byRun !== "running" && waitsFor > 0
						? `Waiting for ${count(waitsFor, "subagent", "subagents")}`
						: turnSublabel(turn, newest ? mainRun : null),
				startedAt: turn.startedAt,
				completedAt: isActive(turnStatus) ? null : turn.endedAt,
				input: turn.prompt,
				output: turn.reply,
				meta: {
					...(turn.from === null ? {} : { From: turn.from }),
					...(turn.error === null ? {} : { Error: turn.error }),
				},
			}),
		);
		stepNodes(own, `c:${session}:${facts.main}:${turn.turn}`, mainOf, turn, byRun === "running", into);
		subagentNodes(own);
	});
	if (turns.length === 0 && mainRun.kind === "busy") {
		const own = `t:${session}:${facts.main}:live`;
		into.push(
			node(own, id, "turn", "Current run", "running", {
				session,
				sublabel: stepWords(mainRun),
				startedAt: mainRun.startedAt,
			}),
		);
		liveNodes(own, `c:${session}:${facts.main}:live`, mainOf, mainRun, into);
	}
	subagentNodes(id);
	return status;
}

const turnId = (session: string, conversation: string, turn: number) => `t:${session}:${conversation}:${turn}`;

/** A turn's label: its prompt, else who reported, else that it began earlier. */
function turnLabel(turn: Turn): string {
	return turn.prompt ?? (turn.from === null ? "Earlier work" : `Report from ${turn.from}`);
}

/** A subagent's node under `parent` with its newest turn's calls. */
function subagentNode(
	facts: SessionFacts,
	subagent: ConversationFacts,
	parent: string,
	rows: readonly TurnRow[],
	into: GraphNode[],
): void {
	const { session } = facts;
	const row = newestTurn(rows, subagent.conversation);
	const status: NodeStatus = subagent.starting ? "queued" : runStatus(subagent.run, row?.turn ?? null);
	const id = `a:${session}:${subagent.conversation}`;
	const of: Of = { session, conversation: subagent.conversation };
	into.push(
		node(id, parent, "subagent", subagent.name, status, {
			...of,
			sublabel: subagent.starting
				? "Starting"
				: (stepWords(subagent.run) ?? (row === undefined ? null : turnSublabel(row.turn, null))),
			startedAt: row?.began || null,
			completedAt: isActive(status) || subagent.lastActivityAt === 0 ? null : subagent.lastActivityAt,
			input: row?.turn.prompt ?? null,
			output: row?.turn.reply ?? null,
			meta: subagent.run.kind === "failed" ? { Reason: subagent.run.reason } : NO_META,
		}),
	);
	if (row !== undefined)
		stepNodes(id, `c:${session}:${subagent.conversation}:${row.turn.turn}`, of, row.turn, status === "running", into);
	else liveNodes(id, `c:${session}:${subagent.conversation}:live`, of, subagent.run, into);
}

/** The graph of `sessions` (newest first) as `scope` says (see the file's head). */
export function buildGraph(sessions: readonly SessionFacts[], scope: Scope): GraphNode[] {
	const nodes: GraphNode[] = [];
	if (scope.root === "session") {
		for (const facts of sessions) sessionNodes(facts, null, scope, nodes);
		return nodes;
	}
	// Projects in the order of their newest session.
	const projects = new Map<string, { name: string; sessions: SessionFacts[] }>();
	for (const facts of sessions) {
		const key = facts.project?.id ?? "";
		const group = projects.get(key) ?? { name: facts.project?.name ?? "Personal", sessions: [] };
		group.sessions.push(facts);
		projects.set(key, group);
	}
	const below: GraphNode[] = [];
	const all: NodeStatus[] = [];
	for (const [key, group] of projects) {
		const id = `p:${key}`;
		const inside: GraphNode[] = [];
		const statuses = group.sessions.map((facts) => sessionNodes(facts, id, scope, inside));
		all.push(...statuses);
		below.push(
			node(id, "root", "project", group.name, groupStatus(statuses), {
				sublabel: count(group.sessions.length, "session", "sessions"),
			}),
			...inside,
		);
	}
	nodes.push(
		node("root", null, "root", "Agents", groupStatus(all), {
			sublabel: count(sessions.length, "session", "sessions"),
		}),
		...below,
	);
	return nodes;
}
