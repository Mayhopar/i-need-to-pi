// End to end on Pi Roam's own test server (a real server on a fresh data folder, a real session worker, a scripted
// model): a session's worker reports its turns, the server keeps them, and a person who may read the session reads
// them from `SessionGraph`, while someone with no role there is refused.
//
// Not part of `node --test graph/test/`: it needs Pi Roam installed beside the bundle (`node_modules`) and Node 26.
//   node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register \
//     --test --test-timeout=120000 graph/e2e/feed.e2e.ts

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SessionGraph, type TurnRow } from "../own.ts";

let t: TestServer;
let folder: FolderPath;
let owner: PagePerson;
let stranger: PagePerson;
let session: SessionId;

const as = async <T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await t.client(who, context)).root(fn, context);

before(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "graph-e2e-")));
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, join(import.meta.dirname, "..")] }, context);
	owner = await machineOwner(t, context);
	stranger = await person(t, { name: "Stranger" }, context);
	session = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi: WorkspaceId = await things.pi({}, ctx);
		const { workspace: home } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Home", input: { folder }, by },
			ctx,
		);
		// The model calls a tool once, then answers.
		const provider = await testModelProvider(
			t,
			{ workspace: home, by: owner, script: [callAnswer("codemode", { code: "return 1" }), "All done."] },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Errands", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
});

after(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("a worker's turns reach the session's readers through the server", async () => {
	const rows = await as(owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		await withTicks(feed, "send")!.submit(
			{ parts: ["Tidy the shed, please."], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
		const graph = await ctx.get(SessionGraph, { session });
		const done = (rows: readonly TurnRow[]) => rows.some((each) => each.turn.outcome === "answered");
		const turns = await until(graph.turns, done, within("the answered turn", ctx));
		const latest = await until(graph.latest, done, within("the answered turn among the latest", ctx));
		return { main, turns, latest };
	});
	assert.equal(rows.turns.length, 1);
	const [row] = rows.turns as [TurnRow];
	assert.equal(row.conversation, rows.main);
	assert.equal(row.owner, "");
	assert.ok(row.began > 0);
	assert.equal(row.turn.prompt, "Tidy the shed, please.");
	assert.equal(row.turn.from, null);
	assert.equal(row.turn.reply, "All done.");
	assert.deepEqual(
		row.turn.steps.map((step) => [step.tool, step.summary, step.endedAt !== null]),
		[["codemode", "return 1", true]],
	);
	assert.deepEqual(rows.latest, rows.turns);
});

it("a worker started anew goes on from what the server kept, and the turns stay as they were", async () => {
	const read = (done: (rows: readonly TurnRow[]) => boolean) =>
		as(owner, async (ctx) => {
			const graph = await ctx.get(SessionGraph, { session });
			return [...(await until(graph.turns, done, within("the turns", ctx)))].sort(
				(a, b) => a.turn.turn - b.turn.turn,
			);
		});
	const [before] = await read((rows) => rows.length === 1);
	// The restart ends every worker; the next message starts the session's again, with nothing in memory.
	t = await t.restart(context);
	await as(owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		await withTicks(feed, "send")!.submit(
			{ parts: ["And sweep the floor."], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
	});
	const rows = await read((found) => found.length === 2 && found.every((each) => each.turn.outcome === "answered"));
	assert.deepEqual(rows[0], before);
	assert.equal(rows[1]?.turn.prompt, "And sweep the floor.");
	assert.equal(rows[1]?.began, before?.began);
});

it("an archived subagent's turns are dropped", async () => {
	// The main agent spawns a subagent that is archived once it answered (`once`), then answers itself. Each of the
	// two runs a short command on its way (a conversation takes the script's answers from its start), so the
	// subagent's turn is reported before it is archived.
	const helped = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi: WorkspaceId = await things.pi({}, ctx);
		const code =
			'const a = await tools.pi__subagents__tools__spawn({ name: "helper", task: "Say hi.", once: true }); return JSON.stringify(a);';
		const provider = await testModelProvider(
			t,
			{
				workspace: pi,
				by: owner,
				script: [callAnswer("codemode", { code }), callAnswer("bash", { command: "sleep 2" }), "Hi."],
			},
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Helped", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
	let seen = false;
	const rows = await as(owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: helped, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: helped, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const graph = await ctx.get(SessionGraph, { session: helped });
		const feed = await ctx.get(AgentConversation, { session: helped, conversation: main });
		await withTicks(feed, "send")!.submit({ parts: ["Get help."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		return until(
			graph.turns,
			(found) => {
				const others = found.some((each) => each.conversation !== main);
				seen ||= others;
				return !others && found.some((each) => each.conversation === main && each.turn.outcome === "answered");
			},
			within("the main conversation's turn alone", ctx),
		);
	});
	assert.equal(rows.length, 1);
	assert.equal(seen, true, "the subagent's turn was reported while it worked");
});

it("someone with no role in the session is refused its turns", async () => {
	await assert.rejects(
		as(stranger, async (ctx) => {
			const graph = await ctx.get(SessionGraph, { session });
			await until(graph.turns, () => true, within("a refusal", ctx));
		}),
	);
});
