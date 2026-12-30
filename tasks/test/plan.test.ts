// When a task is planned, on Pi Roam's real server: people plan, change and clear it, agents only read it, and a
// store written before there were plans opens with every task as it was. Needs Pi Roam installed and its Node;
// skipped without them.
//
//   node --import @earendil-works/pi-roam/v1/testing/register --test tasks/test/plan.test.ts

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BEFORE = fileURLToPath(new URL("./before/", import.meta.url));

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/worker"),
	import("../contract.ts"),
	import("../own.server.ts"),
	import("./before/plugin.ts"),
]).catch(() => null);
const skip = kit === null ? "Pi Roam and its Node are needed" : false;

const NOON = Date.UTC(2027, 2, 10, 12);
const HOUR = 3_600_000;
const PLAN = { start: NOON, minutes: 30 };
const LATER = { start: NOON + 26 * HOUR, minutes: 90 };

describe("a task's plan", { skip }, () => {
	const [v1, testing, worker, contract, ownServer] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	type Server = Awaited<ReturnType<typeof testing.testServer>>;
	type Harness = Awaited<ReturnType<typeof testing.testHarness>>;
	type Ctx = Parameters<Parameters<Server["host"]["root"]>[0]>[0];
	type Host = Pick<Server["host"], "root">;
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

	const held = (ctx: Ctx) => ctx.get(contract.Board, {});
	/** Runs `fn` on the board as `host` holds it: a person's client, or a session's worker. */
	const on = <T>(host: Host, fn: (board: Awaited<ReturnType<typeof held>>, ctx: Ctx) => Promise<T>): Promise<T> =>
		host.root(async (ctx) => fn(await held(ctx), ctx), context);
	/** A new client of the owner's, as another of their pages is. */
	const client = async () => t.client(await testing.owner(t, context), context);
	const listed = (host: Host) => on(host, (board, ctx) => board.list({}, ctx));

	it("P1 an owner plans, changes and clears a task's plan, and a second client sees each", async () => {
		const [one, two] = [await client(), await client()];
		await on(two, async (seen, watching) => {
			const wait = (what: string) => testing.within(what, watching);
			await on(one, async (board, ctx) => {
				const task = (await board.add({ title: "Write" }, ctx)).id;
				await v1.until(seen.cards, (cards) => cards?.length === 1, wait("the task"));
				assert.equal(seen.cards.value?.[0]?.plan, undefined);
				for (const plan of [PLAN, LATER]) {
					assert.deepEqual((await board.update({ task, plan }, ctx)).plan, plan);
					const cards = await v1.until(
						seen.cards,
						(now) => now?.[0]?.plan?.start === plan.start,
						wait("the plan"),
					);
					assert.deepEqual(cards?.[0]?.plan, plan);
				}
				assert.equal("plan" in (await board.update({ task, plan: null }, ctx)), false);
				const cards = await v1.until(seen.cards, (now) => now?.[0]?.plan === undefined, wait("no plan"));
				assert.equal(cards?.length, 1);

				// A task may be planned as it is made.
				const made = await board.add({ title: "Planned", plan: PLAN }, ctx);
				assert.deepEqual(made.plan, PLAN);
				const both = await v1.until(seen.cards, (now) => now?.[1]?.plan !== undefined, wait("the second task"));
				assert.deepEqual(both?.[1], made);
			});
		});
		assert.deepEqual(t.errors, []);
	});

	it("P2 a plan commits with other fields, stays when unnamed, and moves or starts nothing", async () => {
		await on(await client(), async (board, ctx) => {
			const { id: task } = await board.add({ title: "Write", column: "review" }, ctx);
			const both = await board.update({ task, title: "Write it", priority: "high", plan: PLAN }, ctx);
			assert.deepEqual([both.title, both.priority, both.plan], ["Write it", "high", PLAN]);
			assert.deepEqual([both.column, both.session, both.unsent], ["review", undefined, undefined]);
			assert.equal(await board.standing({ task }, ctx), "none");

			assert.deepEqual((await board.update({ task, description: "Short." }, ctx)).plan, PLAN);
			assert.deepEqual((await board.move({ task, column: "done" }, ctx)).plan, PLAN);
			const same = await board.update({ task, plan: PLAN }, ctx);
			assert.deepEqual([same.column, same.plan], ["done", PLAN]);

			// One transaction: a refused title leaves the plan as it was, set or cleared.
			await assert.rejects(board.update({ task, title: "  ", plan: LATER }, ctx), /needs a title/);
			await assert.rejects(board.update({ task, title: "  ", plan: null }, ctx), /needs a title/);
			assert.deepEqual(await board.list({}, ctx), [same]);
		});
		assert.deepEqual(t.errors, []);
	});

	it("P3 refuses a plan out of bounds and changes nothing", async () => {
		await on(await client(), async (board, ctx) => {
			const { id: task } = await board.add({ title: "Write", plan: PLAN }, ctx);
			const before = await board.list({}, ctx);
			const wrong = [
				{ start: NOON, minutes: 14 },
				{ start: NOON, minutes: 1441 },
				{ start: NOON, minutes: 30.5 },
				{ start: NOON + 0.5, minutes: 30 },
				{ start: Date.UTC(2000, 0, 1) - 1, minutes: 30 },
				{ start: Date.UTC(2100, 0, 1) + 1, minutes: 30 },
			];
			for (const plan of wrong) {
				await assert.rejects(board.update({ task, title: "Changed", plan }, ctx), JSON.stringify(plan));
				await assert.rejects(board.add({ title: "Another", plan }, ctx), JSON.stringify(plan));
			}
			assert.deepEqual(await board.list({}, ctx), before);
			for (const plan of [
				{ start: Date.UTC(2000, 0, 1), minutes: 15 },
				{ start: Date.UTC(2100, 0, 1), minutes: 1440 },
			])
				assert.deepEqual((await board.update({ task, plan }, ctx)).plan, plan);
		});
		assert.deepEqual(t.errors, []);
	});

	it("P4 no agent plans a task, and its list shows when one is planned", async () => {
		const owner = await client();
		const card = await on(owner, (board, ctx) => board.add({ title: "Write", plan: PLAN }, ctx));
		h = await testing.testHarness(t, { plugins: [ROOT] }, context);

		// The board itself, held by the session's worker.
		const refusal = /only a person plans a task/;
		await on(h.host, async (board, ctx) => {
			for (const plan of [LATER, null])
				await assert.rejects(board.update({ task: card.id, title: "Taken", plan }, ctx), refusal);
			await assert.rejects(board.add({ title: "Mine", plan: LATER }, ctx), refusal);
			// What the store never sees unnamed is still theirs to change.
			assert.deepEqual((await board.update({ task: card.id, priority: "low" }, ctx)).plan, PLAN);
		});
		assert.deepEqual(await listed(owner), [{ ...card, priority: "low" }]);

		// The agents' tools: `plan` is none of their arguments, whether the call is refused or the field dropped.
		h.respond([
			worker.fauxAssistantMessage(
				[
					worker.fauxToolCall("codemode", {
						code:
							`const plan = ${JSON.stringify(LATER)}; const task = ${JSON.stringify(card.id)}; ` +
							"for (const given of [plan, null]) " +
							"await tools.local__tasks__tools__update({ task, plan: given }).catch(() => {}); " +
							'await tools.local__tasks__tools__add({ title: "Mine", plan }).catch(() => {}); ' +
							"return await tools.local__tasks__tools__list({});",
					}),
				],
				{ stopReason: "toolUse" },
			),
			worker.fauxAssistantMessage([worker.fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Plan the task.", context)).status, "done");
		const text = h.results()[0]!.text;
		const { tasks } = JSON.parse(text.slice(text.indexOf("{"))) as { tasks: { id: string; plan?: unknown }[] };
		assert.deepEqual(tasks.find(({ id }) => id === card.id)?.plan, PLAN);
		assert.deepEqual(
			(await listed(owner)).flatMap(({ id, plan }) => (plan === undefined ? [] : [[id, plan]])),
			[[card.id, PLAN]],
		);
		assert.deepEqual(t.errors, []);
	});

	it("P5 deleting a planned task deletes its plan", async () => {
		/** The tasks whose plans the store holds. */
		const plans = () =>
			t.host.root(async (ctx) => {
				const store = await ctx.get(ownServer.BoardStore, {});
				return (await store.plans.all.page({}, 10, ctx)).items.map(({ task }) => task);
			}, context);
		const [gone, kept] = await on(await client(), async (board, ctx) => [
			await board.add({ title: "Write", plan: PLAN }, ctx),
			await board.add({ title: "Stay", plan: LATER }, ctx),
		]);
		assert.deepEqual((await plans()).sort(), [gone!.id, kept!.id].sort());
		await on(await client(), (board, ctx) => board.remove({ task: gone!.id }, ctx));
		assert.deepEqual(await listed(await client()), [kept]);
		assert.deepEqual(await plans(), [kept!.id]);
		await on(await client(), (board, ctx) => board.remove({ task: kept!.id }, ctx));
		assert.deepEqual(await listed(await client()), []);
		assert.deepEqual(await plans(), []);
		assert.deepEqual(t.errors, []);
	});

	it("P7 of two people planning one task the last whole plan stands", async () => {
		const [one, two] = [await client(), await client()];
		const { id: task } = await on(one, (board, ctx) => board.add({ title: "Write" }, ctx));
		await on(one, (board, ctx) => board.update({ task, plan: PLAN }, ctx));
		await on(two, (board, ctx) => board.update({ task, plan: LATER }, ctx));
		assert.deepEqual((await listed(one))[0]?.plan, LATER);
		await on(one, (board, ctx) => board.update({ task, plan: PLAN }, ctx));
		assert.deepEqual((await listed(two))[0]?.plan, PLAN);
		assert.deepEqual(t.errors, []);
	});
});

describe("a store from before there were plans", { skip }, () => {
	const [v1, testing, , contract, , before] = kit!;
	const context = v1.BACKGROUND_CONTEXT;

	it("P6 opens with every task as it was, takes a plan and keeps it over a restart", async () => {
		const folder = await realpath(await mkdtemp(join(tmpdir(), "tasks-before-")));
		const plugin = join(folder, "tasks");
		let t: Awaited<ReturnType<typeof testing.testServer>> | undefined;
		try {
			await cp(BEFORE, plugin, { recursive: true });
			t = await testing.testServer({ plugins: [plugin] }, context);
			const session = testing.ids.workspace;
			const task = (id: string, over: object) => ({
				...{ id, title: `Task ${id}`, description: "", priority: "none", column: "backlog", createdAt: 1 },
				...over,
			});
			const tasks = [
				task("plain", { description: "Two\nlines.", priority: "urgent", column: "blocked", createdAt: 1 }),
				task("sent", { priority: "low", column: "done", createdAt: 2 }),
				task("unsent", { column: "in-progress", createdAt: 3 }),
			];
			const links = [
				{ task: "sent", session: session("s-sent"), at: 20, sent: true },
				{ task: "unsent", session: session("s-unsent"), at: 30, sent: false },
			];
			await t.host.root(
				async (ctx) => (await ctx.get(before.Before, {})).fill({ tasks, links }, ctx),
				testing.within("the old store's rows", context),
			);

			// The present plugin in the fixture's place, on the same store.
			for (const name of await readdir(plugin)) await rm(join(plugin, name), { recursive: true });
			await cp(ROOT, plugin, { recursive: true, filter: (from) => basename(from) !== "test" });
			await t.apply(context);
			t = await t.restart(context);

			type Ctx = Parameters<Parameters<typeof t.host.root>[0]>[0];
			type Held = Awaited<ReturnType<typeof held>>;
			const held = (ctx: Ctx) => ctx.get(contract.Board, {});
			const onBoard = async <T>(fn: (board: Held, ctx: Ctx) => Promise<T>): Promise<T> => {
				const page = await t!.client(await testing.owner(t!, context), context);
				return page.root(async (ctx) => fn(await held(ctx), ctx), context);
			};
			const same = [
				tasks[0],
				{ ...tasks[1], session: "s-sent" },
				{ ...tasks[2], session: "s-unsent", unsent: true },
			];
			assert.deepEqual(await onBoard((board, ctx) => board.list({}, ctx)), same);

			const planned = same.map((card) => ({ ...card, plan: PLAN }));
			await onBoard(async (board, ctx) => {
				for (const { id } of await board.list({}, ctx)) await board.update({ task: id, plan: PLAN }, ctx);
			});
			t = await t.restart(context);
			assert.deepEqual(await onBoard((board, ctx) => board.list({}, ctx)), planned);
			assert.deepEqual(t.errors, []);
		} finally {
			await t?.close(context);
			await rm(folder, { recursive: true, force: true });
		}
	});
});
