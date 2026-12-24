// The plugin on Pi Roam's real server (its test server, on a data directory of its own) and with an agent on a faux
// model: the board for an owner, its refusal for anyone else, and the agents' tools from a script. Needs Pi Roam
// installed and its Node; skipped without them, so `node --test tasks/test/` passes on any Node.
//
//   node --import @earendil-works/pi-roam/v1/testing/register --test tasks/test/e2e.test.ts

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/worker"),
	import("../own.ts"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("../own.server.ts"),
]).catch(() => null);

describe("the board on a server", { skip: kit === null ? "Pi Roam and its Node are needed" : false }, () => {
	const [v1, testing, worker, own, server, sessions, ownServer] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	type Server = Awaited<ReturnType<typeof testing.testServer>>;
	type Harness = Awaited<ReturnType<typeof testing.testHarness>>;
	type Person = Awaited<ReturnType<typeof testing.owner>>;
	let t: Server;
	let h: Harness | undefined;

	beforeEach(async () => {
		t = await testing.testServer({ plugins: [ROOT, testing.TEST_MODEL_PROVIDER] }, context);
	});
	afterEach(async () => {
		try {
			await h?.close(context);
		} finally {
			h = undefined;
			await t?.close(context);
		}
	});

	/** Runs `fn` on the board as `who` holds it, over a link signed in as them (what their page does). */
	async function onBoard<T>(
		who: Person,
		fn: (board: Awaited<ReturnType<typeof held>>, ctx: Parameters<typeof held>[0]) => Promise<T>,
	): Promise<T> {
		const client = await t.client(who, context);
		return client.root(async (ctx) => fn(await held(ctx), ctx), context);
	}
	const held = (ctx: Parameters<Parameters<Server["host"]["root"]>[0]>[0]) => ctx.get(own.Board, {});

	it("lets an owner add, move, change and delete tasks, each change followed", async () => {
		await onBoard(await testing.owner(t, context), async (board, ctx) => {
			const wait = (what: string) => testing.within(what, ctx);
			assert.deepEqual(await v1.until(board.cards, (cards) => cards !== undefined, wait("the empty board")), []);

			const first = await board.add({ title: "  Write the plugin " }, ctx);
			assert.deepEqual(
				[first.title, first.description, first.priority, first.column],
				["Write the plugin", "", "none", "backlog"],
			);
			const second = await board.add(
				{ title: "Check it", description: "by hand", priority: "high", column: "review" },
				ctx,
			);
			await v1.until(board.cards, (cards) => cards?.length === 2, wait("two cards"));
			assert.deepEqual(
				(await board.list({}, ctx)).map(({ id }) => id),
				[first.id, second.id],
			);

			assert.equal((await board.move({ task: first.id, column: "in-progress" }, ctx)).column, "in-progress");
			const changed = await board.update({ task: first.id, priority: "urgent" }, ctx);
			assert.deepEqual(
				[changed.title, changed.priority, changed.column],
				["Write the plugin", "urgent", "in-progress"],
			);
			await assert.rejects(board.update({ task: first.id, title: "   " }, ctx), /needs a title/);
			await assert.rejects(board.move({ task: "nope" as typeof first.id, column: "done" }, ctx), /no task nope/);

			// A form's save: fields and column in one call.
			const saved = await board.update({ task: second.id, title: "Check it twice", column: "done" }, ctx);
			assert.deepEqual([saved.title, saved.priority, saved.column], ["Check it twice", "high", "done"]);

			await board.remove({ task: second.id }, ctx);
			const left = await v1.until(board.cards, (cards) => cards?.length === 1, wait("one card left"));
			assert.deepEqual(left, [changed]);
		});
		assert.deepEqual(t.errors, []);
	});

	it("refuses someone who is no owner", async () => {
		const ann = await testing.person(t, { name: "Ann" }, context);
		await assert.rejects(
			onBoard(ann, (board, ctx) => board.add({ title: "Mine" }, ctx)),
			/owner/,
		);
	});

	it("gives agents the five tools, and an owner sees what they did", async () => {
		h = await testing.testHarness(t, { plugins: [ROOT] }, context);
		h.respond([
			worker.fauxAssistantMessage(
				[
					worker.fauxToolCall("codemode", {
						code:
							'const a = await tools.local__tasks__tools__add({ title: "From an agent", priority: "low" }); ' +
							'const b = await tools.local__tasks__tools__add({ title: "To delete" }); ' +
							'await tools.local__tasks__tools__move({ task: a.id, column: "in-progress" }); ' +
							'await tools.local__tasks__tools__update({ task: a.id, description: "started" }); ' +
							"await tools.local__tasks__tools__remove({ task: b.id }); " +
							"const all = await tools.local__tasks__tools__list({}); " +
							'const none = await tools.local__tasks__tools__list({ column: "done" }); ' +
							"return { all: all.tasks, none: none.tasks.length };",
					}),
				],
				{ stopReason: "toolUse" },
			),
			worker.fauxAssistantMessage([worker.fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Use the board.", context)).status, "done");
		const text = h.results()[0]!.text;
		const answer = JSON.parse(text.slice(text.indexOf("{")));
		assert.equal(answer.none, 0);
		assert.equal(answer.all.length, 1);
		const [task] = answer.all;
		assert.deepEqual(
			[task.title, task.description, task.priority, task.column],
			["From an agent", "started", "low", "in-progress"],
		);

		const cards = await onBoard(await testing.owner(t, context), (board, ctx) =>
			v1.until(board.cards, (now) => now?.length === 1, testing.within("the agent's card", ctx)),
		);
		assert.equal(cards?.[0]?.id, task.id);
		assert.deepEqual(t.errors, []);
	});

	it("starts a session from a task: its first message the task, the card linked and in progress", async () => {
		const who = await testing.owner(t, context);
		const pi = await t.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
		await testing.testModelProvider(t, { workspace: pi, by: who, script: ["On it."] }, context);

		await onBoard(who, async (board, ctx) => {
			const wait = (what: string) => testing.within(what, ctx);
			const task = await board.add({ title: "Fix the rail", description: "It jumps." }, ctx);
			const started = await board.start({ task: task.id }, ctx);
			assert.equal(started.column, "in-progress");
			assert.ok(started.session !== undefined, "the card names its session");
			assert.equal(started.unsent, undefined, "its session got its first message");
			assert.equal(await board.standing({ task: task.id }, ctx), "live");
			await assert.rejects(board.start({ task: task.id }, ctx), /started its session already/);
			const cards = await v1.until(board.cards, (now) => now?.[0]?.session !== undefined, wait("the linked card"));
			assert.deepEqual(cards, [started]);

			// The session: named by the task, the person's, and answering the task's words.
			const session = v1.sessionOf(started.session);
			const place = await ctx.get(v1.Workspace, { workspace: started.session });
			const info = await v1.until(place.info, (now) => now !== undefined, wait("the session's info"));
			assert.equal(info?.name, "Fix the rail");
			const said = await t.host.root(async (root) => {
				const control = await root.get(sessions.SessionControl, { session });
				for (;;) {
					const answer = await control.answer({ entries: 20 }, root);
					if (answer.state === "idle" && answer.answers.length > 0) return answer.answers;
					await new Promise((done) => setTimeout(done, 100));
				}
			}, wait("the session's answer"));
			assert.equal(said.at(-1)?.text, "On it.");
			// What the card reads of it, with no worker asked: it answered and asks nothing more.
			const activity = await v1.until(
				v1.withTicks(place, "read")?.activity ?? place.activity,
				(now) => now?.attention === "none" && typeof now.summary?.answeredAt === "number",
				wait("the session at rest"),
			);
			assert.equal(activity?.attention, "none");

			// Archived, the card keeps its session and Start says why it does nothing; restored, it is as before.
			const move = v1.withTicks(await ctx.get(v1.Workspace, { workspace: pi }), "move")!;
			await move.archiveWorkspace({ workspace: started.session, archived: true }, ctx);
			assert.equal(await board.standing({ task: task.id }, ctx), "archived");
			await assert.rejects(board.start({ task: task.id }, ctx), /session is archived/);
			await move.archiveWorkspace({ workspace: started.session, archived: false }, ctx);
			assert.equal(await board.standing({ task: task.id }, ctx), "live");
			await assert.rejects(board.start({ task: task.id }, ctx), /started its session already/);

			// Removed, the task starts another.
			await move.removeWorkspace({ workspace: started.session }, ctx);
			assert.equal(await board.standing({ task: task.id }, ctx), "removed");
			const again = await board.start({ task: task.id }, ctx);
			assert.ok(again.session !== undefined && again.session !== started.session, "a new session");
			assert.equal(again.unsent, undefined);
			assert.equal(await board.standing({ task: task.id }, ctx), "live");
		});

		assert.deepEqual(t.errors, []);
	});

	it("sends the task again to a session that never got it", async () => {
		const who = await testing.owner(t, context);
		const pi = await t.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
		const provider = await testing.testModelProvider(t, { workspace: pi, by: who, script: ["On it."] }, context);
		const model = { provider, model: testing.ids.model("faux-1"), thinking: "off" } as const;

		await onBoard(who, async (board, ctx) => {
			const task = await board.add({ title: "Fix the rail" }, ctx);
			// A start that stopped half way: the session made and linked, its first message never sent.
			const session = await t.host.root(async (root) => {
				const things = await root.get(server.Things, {});
				const made = await server.makeWorkspace(
					things,
					sessions.SessionWorkspace,
					{ workspace: pi, name: "Fix the rail", input: { model }, by: { kind: "person", person: who.person } },
					root,
				);
				await (await root.get(ownServer.BoardStore, {})).link({ task: task.id, session: made.workspace }, root);
				return made.workspace;
			}, context);
			const half = await v1.until(
				board.cards,
				(now) => now?.[0]?.session !== undefined,
				testing.within("the half-started card", ctx),
			);
			assert.deepEqual([half?.[0]?.session, half?.[0]?.unsent, half?.[0]?.column], [session, true, "in-progress"]);

			// Start takes it up: the same session, now with its message.
			const started = await board.start({ task: task.id }, ctx);
			assert.deepEqual([started.session, started.unsent], [session, undefined]);
			const said = await t.host.root(
				async (root) => {
					const control = await root.get(sessions.SessionControl, { session: v1.sessionOf(session) });
					for (;;) {
						const answer = await control.answer({ entries: 20 }, root);
						if (answer.state === "idle" && answer.answers.length > 0) return answer.answers;
						await new Promise((done) => setTimeout(done, 100));
					}
				},
				testing.within("the session's answer", ctx),
			);
			assert.equal(said.length, 1, "one message, one answer");
			await assert.rejects(board.start({ task: task.id }, ctx), /started its session already/);
		});
		assert.deepEqual(t.errors, []);
	});

	it("has one door in Pi, which nobody removes or makes again, and which only Pi's admins get", async () => {
		const who = await testing.owner(t, context);
		const pi = await t.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
		/** The door's rows as `person` is given them: waited for where `some` are expected, else after a moment. */
		const doorsOf = async (person: Person, some: boolean) => {
			const client = await t.client(person, context);
			return client.root(async (ctx) => {
				const things = await ctx.get(v1.ThingsList, { workspace: pi, kind: own.TasksKind.name, from: "" });
				if (some) return (await v1.until(things.list, (now) => (now?.rows.length ?? 0) > 0, ctx))!.rows;
				const listed = await things.list.watch(ctx);
				await new Promise((done) => setTimeout(done, 500));
				const rows = listed.value.rows;
				await listed.stop();
				return rows;
			}, context);
		};
		const doors = await doorsOf(who, true);
		assert.deepEqual(
			doors.map(({ name, fixed, ticks }) => [name, fixed, ticks]),
			[["Tasks", true, ["read"]]],
		);
		const client = await t.client(who, context);
		await client.root(async (ctx) => {
			const place = await ctx.get(v1.Workspace, { workspace: pi });
			const move = v1.withTicks(place, "move")!;
			await assert.rejects(move.removeThing({ thing: doors[0]!.thing }, ctx));
			// New… offers no second one.
			const makes = await v1.until(place.makes, (now) => now !== undefined, ctx);
			assert.equal(makes?.includes(own.TasksKind.name), false);
		}, context);
		const editor = await testing.person(t, { name: "Ed", in: [pi], role: "editor" }, context);
		assert.deepEqual(await doorsOf(editor, false), [], "an Editor of Pi gets no row");
		const admin = await testing.person(t, { name: "Ada", in: [pi], role: "admin" }, context);
		// An Admin of Pi who is no owner gets the row; the board behind it stays the owners'.
		assert.equal((await doorsOf(admin, true)).length, 1);
		await assert.rejects(
			onBoard(admin, (board, ctx) => board.list({}, ctx)),
			/owner/,
		);
	});

	it("lets no agent start a session through the board", async () => {
		h = await testing.testHarness(t, { plugins: [ROOT] }, context);
		h.respond([
			worker.fauxAssistantMessage(
				[
					worker.fauxToolCall("codemode", {
						code: 'return Object.keys(tools).filter((name) => name.startsWith("local__tasks__"));',
					}),
				],
				{ stopReason: "toolUse" },
			),
			worker.fauxAssistantMessage([worker.fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Which task tools are there?", context)).status, "done");
		assert.doesNotMatch(h.results()[0]!.text, /start/);
	});
});
