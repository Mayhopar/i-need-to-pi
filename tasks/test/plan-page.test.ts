// A task planned from its own form, in a real page: Pi Roam's test server and a headless Chromium, signed in as the
// owner, in a zone that is not the test's own. Skipped unless asked for, as page.test.ts is:
//
//   PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> \
//     node --import @earendil-works/pi-roam/v1/testing/register --test tasks/test/plan-page.test.ts
//
// `TASKS_SHOTS` (a folder) keeps screenshots of the steps.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.TASKS_SHOTS;

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("../contract.ts"),
]).catch(() => null);
const skip = kit === null ? "Pi Roam and its Node are needed" : kit[1].BROWSER_SKIP;

/** The page's zone: nine hours ahead of UTC all year, so a time read in another zone shows. */
const ZONE = "Asia/Tokyo";
/** 14:30 on 10 March 2027 in that zone. */
const TYPED = "2027-03-10T14:30";
const START = Date.UTC(2027, 2, 10, 5, 30);

const FIELD = "[data-tasks-plan-start]";
const LENGTH = "[data-tasks-plan-minutes]";

for (const look of ["desktop", "phone"] as const) {
	describe(`a task planned from its form (${look})`, { skip }, () => {
		const [v1, testing, server, sessions, contract] = kit!;
		const context = v1.BACKGROUND_CONTEXT;
		let page: Awaited<ReturnType<typeof testing.openPage>>;
		type Ctx = Parameters<Parameters<typeof page.server.host.root>[0]>[0];
		const held = (ctx: Ctx) => ctx.get(contract.Board, {});
		/** Runs `fn` on the board as another page of the owner's holds it. */
		const elsewhere = async <T>(fn: (board: Awaited<ReturnType<typeof held>>, ctx: Ctx) => Promise<T>) =>
			(await page.server.client(page.as, context)).root(async (ctx) => fn(await held(ctx), ctx), context);
		const read = async (title: string) =>
			(await elsewhere((board, ctx) => board.list({}, ctx))).find((card) => card.title === title);

		const shot = async (name: string) => {
			if (SHOTS !== undefined) await page.browser.screenshot(`${SHOTS}/${look}-${name}.png`);
		};
		const value = () => page.browser.evaluate<string>(`document.querySelector('${FIELD}').value`);
		const length = () => page.browser.evaluate<string>(`document.querySelector('${LENGTH}').textContent.trim()`);

		/** Opens the form of the task `id` from its card. */
		const open = async (id: string) => {
			await page.browser.click(`[data-tasks-card="${id}"] button`);
			await page.browser.settled(FIELD);
		};
		/** Saves with the form's button; the sheet closes. */
		const save = async () => {
			await page.browser.click("[data-tasks-save]");
			await page.browser.wait(`document.querySelector('[data-tasks-title]') === null`);
		};
		/** Fills the date field as its picker does: the whole value at once (the order of its parts is the locale's). */
		const fill = (text: string) =>
			page.browser.evaluate(
				`(() => { const field = document.querySelector('${FIELD}'); ` +
					`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(text)}); ` +
					`field.dispatchEvent(new Event("input", { bubbles: true })); })()`,
			);
		/** Types one digit into the date field's first part, which leaves the field half typed. */
		const halfType = async () => {
			await page.browser.evaluate(`document.querySelector('${FIELD}').focus()`);
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "1", code: "Digit1", text: "1" });
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "1", code: "Digit1" });
			await page.browser.wait(`document.querySelector('${FIELD}').validity.badInput`);
		};
		const pickLength = async (label: string) => {
			await page.browser.click(LENGTH);
			const option = `[...document.querySelectorAll('[role="option"]')].find((o) => o.checkVisibility() && o.textContent === ${JSON.stringify(label)})`;
			await page.browser.wait(`${option} !== undefined`);
			await page.browser.evaluate(`${option}.setAttribute("data-test-option", "")`);
			await page.browser.settled("[data-test-option]");
			await page.browser.click("[data-test-option]");
			await page.browser.wait(
				`[...document.querySelectorAll('[role="option"]')].every((o) => !o.checkVisibility())`,
			);
			assert.equal(await length(), label);
		};
		const clean = () => {
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		};

		let address: string;
		before(async () => {
			page = await testing.openPage(
				{
					plugins: [ROOT, testing.TEST_MODEL_PROVIDER],
					as: testing.owner,
					viewport: look === "phone" ? testing.PHONE : testing.DESKTOP,
				},
				context,
			);
			await page.browser.call("Emulation.setTimezoneOverride", { timezoneId: ZONE });
			const pi = await page.server.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
			const provider = await testing.testModelProvider(
				page.server,
				{ workspace: pi, by: page.as, script: ["Here."] },
				context,
			);
			const model = { provider, model: testing.ids.model("faux-1"), thinking: "off" } as const;
			const session = await page.server.host.root(async (root) => {
				const made = await server.makeWorkspace(
					await root.get(server.Things, {}),
					sessions.SessionWorkspace,
					{ workspace: pi, name: "Plan", input: { model }, by: { kind: "person", person: page.as.person } },
					root,
				);
				return made.workspace;
			}, context);
			address = `/at/w/${session}/-/~side/local.tasks.pane?app=pi.coding.app`;
		});
		beforeEach(async () => {
			await page.open(address);
			await page.browser.wait(`document.querySelector('[data-tasks-pane] [data-tasks="ready"]') !== null`);
		});
		after(async () => {
			await page?.close(context);
		});

		/** A task made elsewhere, its card on the board. */
		const task = async (title: string, plan?: { start: number; minutes: number }) => {
			const { id } = await elsewhere((board, ctx) => board.add({ title, ...(plan && { plan }) }, ctx));
			await page.browser.wait(`document.querySelector('[data-tasks-card="${id}"]') !== null`);
			return id;
		};

		it("F1 plans a task from its form and shows the plan when opened again", async () => {
			const id = await task("Write");
			await open(id);
			assert.equal(await value(), "");
			assert.equal(await page.browser.evaluate(`document.querySelector('${LENGTH}').disabled`), true);
			await fill(TYPED);
			assert.equal(await length(), "30 minutes");
			await pickLength("1.5 hours");
			await shot("f1-planned");
			// Nothing in the form reaches past its sheet's edge.
			assert.ok(
				await page.browser.evaluate(
					`[...document.querySelectorAll('${FIELD}, ${LENGTH}, [data-tasks-plan-clear]')].every((e) => { const b = e.getBoundingClientRect(), f = e.closest("form").getBoundingClientRect(); return b.width > 0 && b.left >= f.left - 1 && b.right <= f.right + 1; })`,
				),
			);
			await save();
			const saved = await read("Write");
			assert.deepEqual(saved?.plan, { start: START, minutes: 90 });
			assert.deepEqual([saved?.column, saved?.session], ["backlog", undefined], "planning starts nothing");

			await open(id);
			assert.deepEqual([await value(), await length()], [TYPED, "1.5 hours"]);
			assert.equal(await page.browser.evaluate(`document.querySelector('[data-tasks-save]').disabled`), true);
			clean();
		});

		it("F2 changes the length alone, then clears the plan; the title stays", async () => {
			// Seconds and an odd length, as another program may plan: the field shows minutes, the start stays whole.
			const start = START + 12_345;
			const id = await task("Call", { start, minutes: 100 });
			await open(id);
			assert.deepEqual([await value(), await length()], [TYPED, "1 hour 40 minutes"]);
			await pickLength("45 minutes");
			await save();
			assert.deepEqual((await read("Call"))?.plan, { start, minutes: 45 });

			await open(id);
			await page.browser.click("[data-tasks-plan-clear]");
			assert.equal(await value(), "");
			await save();
			const cleared = await read("Call");
			assert.equal(cleared?.id, id);
			assert.equal(cleared?.plan, undefined);
			clean();
		});

		it("F3 leaves a plan made elsewhere while the form is open, where only the title is saved", async () => {
			const plan = { start: START, minutes: 60 };
			for (const [title, before] of [
				["Fresh", undefined],
				["Moved", { start: START + 86_400_000, minutes: 15 }],
			] as const) {
				const id = await task(title, before);
				await open(id);
				await elsewhere((board, ctx) => board.update({ task: id, plan }, ctx));
				await page.browser.type("[data-tasks-title]", " today");
				await save();
				const saved = await read(`${title} today`);
				assert.deepEqual([saved?.id, saved?.plan], [id, plan]);
			}
			clean();
		});

		it("F4 saves no half typed date and says so, and makes a new task planned", async () => {
			const said = `document.querySelector('[data-tasks-plan-error]')?.checkVisibility() === true`;
			const plan = { start: START, minutes: 30 };
			const id = await task("Half", plan);
			await open(id);
			await page.browser.type("[data-tasks-title]", " done");
			await page.browser.click("[data-tasks-plan-clear]");
			await halfType();
			await page.browser.click("[data-tasks-save]");
			await page.browser.wait(said);
			await shot("f4-half");
			// Ctrl+Enter goes the same way.
			await page.browser.click("[data-tasks-title]");
			await page.browser.call("Input.dispatchKeyEvent", {
				type: "keyDown",
				key: "Enter",
				code: "Enter",
				modifiers: 2,
			});
			await page.browser.call("Input.dispatchKeyEvent", {
				type: "keyUp",
				key: "Enter",
				code: "Enter",
				modifiers: 2,
			});
			await page.browser.evaluate("new Promise((done) => setTimeout(done, 200))");
			assert.ok(await page.browser.evaluate(said));
			assert.deepEqual((await read("Half"))?.plan, plan, "nothing was saved");
			// Clear empties a half typed field too, and what it said goes.
			await page.browser.click("[data-tasks-plan-clear]");
			assert.equal(await page.browser.evaluate(`document.querySelector('${FIELD}').validity.badInput`), false);
			await page.browser.wait(`!(${said})`);
			await save();
			assert.equal((await read("Half done"))?.plan, undefined);

			// A new task: half typed it is not made; whole it is made planned.
			await page.browser.click("[data-tasks-new]");
			await page.browser.type("[data-tasks-title]", "Planned new");
			await halfType();
			await page.browser.click("[data-tasks-save]");
			await page.browser.wait(said);
			assert.equal(await read("Planned new"), undefined);
			await fill(TYPED);
			await page.browser.wait(`!(${said})`);
			await pickLength("2 hours");
			await save();
			assert.deepEqual((await read("Planned new"))?.plan, { start: START, minutes: 120 });

			assert.deepEqual(await page.browser.leave(), []);
			clean();
		});
	});
}
