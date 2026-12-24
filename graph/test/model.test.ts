import assert from "node:assert/strict";
import { it } from "node:test";
import {
	buildGraph,
	type ConversationFacts,
	type GraphNode,
	lookOf,
	type RunFacts,
	type SessionFacts,
	type TurnRow,
} from "../model.ts";
import type { Step, Turn } from "../turns.ts";

const IDLE: RunFacts = { kind: "idle" };
const busy = (tools: readonly string[] = []): RunFacts => ({
	kind: "busy",
	startedAt: 500,
	step: tools.length > 0 ? "tools" : "thinking",
	tools,
});

const step = (id: string, extra: Partial<Step> = {}): Step => ({
	id,
	tool: "bash",
	summary: `run ${id}`,
	startedAt: 1,
	endedAt: 2,
	failed: false,
	input: null,
	output: null,
	nested: 0,
	...extra,
});
const turn = (id: number, extra: Partial<Turn> = {}): Turn => ({
	turn: id,
	prompt: `prompt ${id}`,
	from: null,
	startedAt: id * 100,
	endedAt: id * 100 + 50,
	steps: [],
	dropped: 0,
	reply: null,
	outcome: "answered",
	error: null,
	...extra,
});
const row = (conversation: string, value: Turn, began = 0): TurnRow => ({
	conversation,
	began,
	owner: "",
	turn: value,
});
const conversation = (key: string, name: string, run: RunFacts = IDLE, extra: Partial<ConversationFacts> = {}) => ({
	conversation: key,
	name,
	run,
	lastActivityAt: 1,
	starting: false,
	...extra,
});
const session = (id: string, extra: Partial<SessionFacts> = {}): SessionFacts => ({
	session: id,
	name: `Session ${id}`,
	project: { id: "w", name: "webshop" },
	attention: "none",
	run: "idle",
	working: 0,
	unread: false,
	reason: null,
	answered: true,
	main: "1",
	conversations: [conversation("1", "Main")],
	subagents: [],
	rows: [],
	...extra,
});

const by = (nodes: readonly GraphNode[]) => new Map(nodes.map((node) => [node.id, node]));
const tree = (nodes: readonly GraphNode[]) =>
	nodes.map((node) => `${node.parentId ?? "-"} > ${node.id} [${node.kind} ${node.status}] ${node.label}`);

it("groups sessions by project under Agents, Personal for those outside any", () => {
	const nodes = buildGraph([session("a"), session("b", { project: null }), session("c")], {
		root: "agents",
		turns: 1,
	});
	assert.deepEqual(tree(nodes), [
		"- > root [root idle] Agents",
		"root > p:w [project idle] webshop",
		"p:w > s:a [session done] Session a",
		"p:w > s:c [session done] Session c",
		"root > p: [project idle] Personal",
		"p: > s:b [session done] Session b",
	]);
});

it("says a session's status from its attention and its run", () => {
	const status = (extra: Partial<SessionFacts>) =>
		buildGraph([session("a", extra)], { root: "session", turns: 1 })[0]?.status;
	assert.equal(status({ run: "busy" }), "running");
	assert.equal(status({ run: "busy", attention: "needs-you" }), "waiting");
	assert.equal(status({ working: 1 }), "running");
	assert.equal(status({ run: "failed" }), "error");
	assert.equal(status({ run: "stopped" }), "interrupted");
	assert.equal(status({ answered: false }), "idle");
	// An answer its viewer has not read needs them; work going on and a failure say more.
	assert.equal(status({ unread: true }), "waiting");
	assert.equal(status({ unread: true, working: 1 }), "running");
	assert.equal(status({ unread: true, run: "failed" }), "error");
});

it("hangs turns and their calls under a session, the newest turn taking the conversation's run", () => {
	const rows = [
		row("1", turn(1, { steps: [step("x")] })),
		row(
			"1",
			turn(5, { outcome: null, steps: [step("a"), step("b", { endedAt: null }), step("c", { failed: true })] }),
		),
	];
	const facts = session("a", { run: "busy", conversations: [conversation("1", "Main", busy(["bash"]))], rows });
	const all = buildGraph([facts], { root: "session", turns: 8 });
	assert.deepEqual(tree(all), [
		"- > s:a [session running] Session a",
		"s:a > t:a:1:1 [turn done] prompt 1",
		"t:a:1:1 > c:a:1:1:x [tool done] bash",
		"s:a > t:a:1:5 [turn running] prompt 5",
		"t:a:1:5 > c:a:1:5:a [tool done] bash",
		"t:a:1:5 > c:a:1:5:b [tool running] bash",
		"t:a:1:5 > c:a:1:5:c [tool error] bash",
	]);
	assert.equal(by(all).get("t:a:1:5")?.sublabel, "Running bash");
	assert.equal(by(all).get("c:a:1:5:b")?.sublabel, "run b");
	// The app shows the newest turn alone.
	const one = buildGraph([facts], { root: "session", turns: 1 });
	assert.equal(one.filter((node) => node.kind === "turn").length, 1);
});

it("marks a call without a result interrupted once its turn is over", () => {
	const rows = [row("1", turn(1, { outcome: "stopped", steps: [step("a", { endedAt: null })] }))];
	const nodes = buildGraph([session("a", { run: "stopped", rows })], { root: "session", turns: 8 });
	assert.deepEqual(tree(nodes).slice(1), [
		"s:a > t:a:1:1 [turn interrupted] prompt 1",
		"t:a:1:1 > c:a:1:1:a [tool interrupted] bash",
	]);
});

it("marks an older turn that never got a call's result interrupted, and one that failed an error", () => {
	const rows = [
		row("1", turn(1, { outcome: null, steps: [step("a", { endedAt: null })] })),
		row("1", turn(2, { outcome: "failed" })),
		row("1", turn(3, { outcome: null, steps: [step("b")] })),
		row("1", turn(4)),
	];
	const nodes = buildGraph([session("a", { rows })], { root: "session", turns: 8 });
	assert.deepEqual(
		nodes.filter((node) => node.kind === "turn").map((node) => node.status),
		["interrupted", "error", "done", "done"],
	);
});

it("gives calls that share an id nodes of their own", () => {
	const rows = [row("1", turn(1, { steps: [step("x"), step("x"), step("x")] }))];
	const ids = buildGraph([session("a", { rows })], { root: "session", turns: 8 }).map((node) => node.id);
	assert.equal(new Set(ids).size, ids.length);
	assert.deepEqual(ids.slice(2), ["c:a:1:1:x", "c:a:1:1:x#2", "c:a:1:1:x#3"]);
});

it("names a turn without a prompt, and counts the earlier calls it has no node for", () => {
	const rows = [
		row("1", turn(1, { prompt: null })),
		row("1", turn(2, { prompt: null, from: "reviewer", dropped: 4, steps: [step("a")] })),
	];
	const nodes = buildGraph([session("a", { rows })], { root: "session", turns: 8 });
	assert.deepEqual(tree(nodes).slice(1), [
		"s:a > t:a:1:1 [turn done] Earlier work",
		"s:a > t:a:1:2 [turn done] Report from reviewer",
		"t:a:1:2 > t:a:1:2::dropped [more done] +4 earlier calls",
		"t:a:1:2 > c:a:1:2:a [tool done] bash",
	]);
});

it("hangs a subagent under the turn it began in, with its own newest calls", () => {
	const rows = [
		row("1", turn(1)),
		row("1", turn(5, { outcome: null })),
		row("7", turn(2, { prompt: "review the diff", reply: "Looks fine.", steps: [step("r")] }), 520),
		row("8", turn(3, { steps: [step("o")] }), 120),
	];
	const subagents = [
		conversation("7", "reviewer", busy(["read"])),
		conversation("8", "old", IDLE),
		conversation("9", "starter", IDLE, { starting: true, lastActivityAt: 0 }),
	];
	const nodes = buildGraph([session("a", { run: "busy", subagents, rows })], { root: "session", turns: 8 });
	assert.deepEqual(tree(nodes).slice(1), [
		"s:a > t:a:1:1 [turn done] prompt 1",
		"t:a:1:1 > a:a:8 [subagent done] old",
		"a:a:8 > c:a:8:3:o [tool done] bash",
		"s:a > t:a:1:5 [turn running] prompt 5",
		"t:a:1:5 > a:a:7 [subagent running] reviewer",
		"a:a:7 > c:a:7:2:r [tool done] bash",
		"t:a:1:5 > a:a:9 [subagent queued] starter",
	]);
	// The main agent rests, its subagent works: the prompt's work goes on.
	assert.equal(by(nodes).get("t:a:1:5")?.sublabel, "Waiting for 2 subagents");
	const reviewer = by(nodes).get("a:a:7");
	assert.equal(reviewer?.input, "review the diff");
	assert.equal(reviewer?.output, "Looks fine.");
	// With the newest turn alone, a subagent of an older turn shows only while it works: under the session.
	const one = buildGraph([session("a", { run: "busy", subagents, rows })], { root: "session", turns: 1 });
	assert.equal(by(one).has("a:a:8"), false);
	const working = subagents.map((each) => (each.conversation === "8" ? { ...each, run: busy() } : each));
	const kept = buildGraph([session("a", { run: "busy", subagents: working, rows })], { root: "session", turns: 1 });
	assert.equal(by(kept).get("a:a:8")?.parentId, "s:a");
});

it("shows the run the server knows of when no turn was reported", () => {
	const facts = session("a", {
		run: "busy",
		conversations: [conversation("1", "Main", busy(["bash", "read"]))],
		rows: null,
	});
	const nodes = buildGraph([facts], { root: "session", turns: 1 });
	assert.deepEqual(tree(nodes).slice(1), [
		"s:a > t:a:1:live [turn running] Current run",
		"t:a:1:live > c:a:1:live:0 [tool running] bash",
		"t:a:1:live > c:a:1:live:1 [tool running] read",
	]);
	// At rest with nothing reported: the session alone.
	assert.equal(buildGraph([session("b", { rows: null })], { root: "session", turns: 1 }).length, 1);
});

it("tells a tool's look from its name", () => {
	assert.equal(lookOf("bash"), "shell");
	assert.equal(lookOf("edit"), "edit");
	assert.equal(lookOf("Write"), "edit");
	assert.equal(lookOf("read"), "read");
	assert.equal(lookOf("grep"), "read");
	assert.equal(lookOf("web_fetch"), "web");
	assert.equal(lookOf("codemode"), "script");
	assert.equal(lookOf("pi__subagents__tools__spawn"), "agent");
	assert.equal(lookOf("pi__canvas__board__make"), "tool");
});
