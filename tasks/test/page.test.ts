// The board in a real page: Pi Roam's test server and a headless Chromium, signed in as the owner. Skipped unless
// asked for, as Pi Roam's own browser tests are:
//
//   PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> \
//     node --import @earendil-works/pi-roam/v1/testing/register --test tasks/test/page.test.ts
//
// `TASKS_PLUGINS` (a folder) loads another plugin root instead of this plugin alone: the whole bundle, to see the
// board in its look. `TASKS_SHOTS` (a folder) keeps screenshots of the steps.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = process.env.TASKS_PLUGINS ?? fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.TASKS_SHOTS;

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
]).catch(() => null);
const skip = kit === null ? "Pi Roam and its Node are needed" : kit[1].BROWSER_SKIP;

const card = (title: string, column?: string) =>
	`[...document.querySelectorAll('${column === undefined ? "" : `[data-tasks-column="${column}"] `}[data-tasks-card]')]` +
	`.find((card) => card.textContent.includes(${JSON.stringify(title)}))`;

for (const look of ["desktop-light", "desktop-dark", "phone-light"] as const) {
	describe(`the board on a page (${look})`, { skip }, () => {
		const [v1, testing, server] = kit!;
		const context = v1.BACKGROUND_CONTEXT;
		let page: Awaited<ReturnType<typeof testing.openPage>>;
		const shot = async (name: string) => {
			if (SHOTS !== undefined) await page.browser.screenshot(`${SHOTS}/${look}-${name}.png`);
		};

		before(async () => {
			page = await testing.openPage(
				{
					plugins: [ROOT, testing.TEST_MODEL_PROVIDER],
					as: testing.owner,
					viewport: look.startsWith("phone") ? testing.PHONE : testing.DESKTOP,
					colorScheme: look.endsWith("dark") ? "dark" : "light",
				},
				context,
			);
			await page.open("/?app=local.tasks.app");
		});
		after(async () => {
			await page?.close(context);
		});

		/** Picks `label` in the open picker. */
		const pick = async (label: string, opened?: () => Promise<void>) => {
			const option = `[...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === ${JSON.stringify(label)})`;
			await page.browser.wait(`${option} !== undefined`);
			await page.browser.evaluate(`${option}.setAttribute("data-test-option", ${JSON.stringify(label)})`);
			await page.browser.settled(`[data-test-option="${label}"]`);
			await opened?.();
			await page.browser.click(`[data-test-option="${label}"]`);
			// Closed: gone, or kept hidden.
			await page.browser.wait(
				`[...document.querySelectorAll('[role="option"]')].every((o) => !o.checkVisibility())`,
			);
		};

		it("adds, moves, filters, changes and deletes a task", async () => {
			const { browser } = page;
			await browser.wait(`document.querySelector('[data-tasks="ready"]') !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelectorAll('[data-tasks-column]').length`),
				5,
				"five columns",
			);
			await shot("1-empty");

			// New task, saved by its button.
			await browser.click("[data-tasks-new]");
			await browser.type("[data-tasks-title]", "Write the report");
			await browser.type("[data-tasks-description]", "Short and true.");
			await shot("2-new");
			await browser.click("[data-tasks-save]");
			await browser.wait(`${card("Write the report", "backlog")} !== undefined`);
			await browser.wait(`document.querySelector('[data-tasks-title]') === null`);

			// A second one, urgent, saved by Ctrl+Enter.
			await browser.click("[data-tasks-new]");
			await browser.type("[data-tasks-title]", "Call the bank");
			await browser.click("[aria-label='Priority']");
			await pick("Urgent");
			await browser.click("[data-tasks-title]");
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", modifiers: 2 });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", modifiers: 2 });
			await browser.wait(`${card("Call the bank", "backlog")}?.querySelector('[data-priority="urgent"]') != null`);
			await browser.wait(`document.querySelector('[data-tasks-title]') === null`);
			await shot("3-two-cards");

			// The filter.
			await browser.type("[data-tasks-filter]", "bank");
			await browser.wait(`${card("Write the report")} === undefined && ${card("Call the bank")} !== undefined`);
			await shot("4-filtered");
			await browser.click('[aria-label="Clear the filter"]');
			await browser.wait(`${card("Write the report")} !== undefined`);

			// The card's own column picker.
			await browser.evaluate(`${card("Call the bank")}.setAttribute("data-test-pick", "")`);
			await browser.click("[data-test-pick] [aria-label^='Column of']");
			await pick("Review", () => shot("5-picker"));
			await browser.wait(`${card("Call the bank", "review")} !== undefined`);
			await shot("6-moved");

			// A drag onto a column (a mouse: not on a phone).
			if (!look.startsWith("phone")) {
				const done = await browser.box('[data-tasks-column="done"]');
				await browser.drag(
					'[data-tasks-column="review"] [data-tasks-card]',
					done.x + done.width / 2,
					done.y + 120,
					() => shot("6a-dragging"),
				);
				await browser.wait(`${card("Call the bank", "done")} !== undefined`);
				await shot("6b-dropped");
			}

			// The task opened, changed and saved.
			await browser.evaluate(`${card("Write the report")}.setAttribute("data-test-open", "")`);
			await browser.click("[data-test-open] button");
			await browser.wait(`document.querySelector('[data-tasks-title]')?.value === "Write the report"`);
			await shot("7-opened");
			await browser.type("[data-tasks-title]", " today");
			await browser.click("[data-tasks-save]");
			await browser.wait(`${card("Write the report today", "backlog")} !== undefined`);
			await browser.wait(`document.querySelector('[data-tasks-title]') === null`);

			// Deleted, after the question.
			await browser.evaluate(`${card("Write the report today")}.setAttribute("data-test-open", "")`);
			await browser.click("[data-test-open] button");
			await browser.click("[data-tasks-delete]");
			await shot("8-delete");
			await browser.evaluate(
				`[...document.querySelectorAll('button')].filter((b) => b.textContent === "Delete").at(-1).setAttribute("data-test-confirm", "")`,
			);
			await browser.click("[data-test-confirm]");
			await browser.wait(`${card("Write the report today")} === undefined`);
			await browser.wait(`document.querySelector('[data-tasks-title]') === null`);
			await shot("9-end");

			assert.equal(await browser.evaluate(`document.querySelectorAll('[data-tasks-card]').length`), 1);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		});

		it("starts a session from a card, says how it stands and opens it", async () => {
			const { browser } = page;
			const pi = await page.server.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
			await testing.testModelProvider(page.server, { workspace: pi, by: page.as, script: ["On it."] }, context);
			await page.open("/?app=local.tasks.app");
			await browser.wait(`document.querySelector('[data-tasks="ready"]') !== null`);

			await browser.click("[data-tasks-start]");
			await browser.wait(`${card("Call the bank", "in-progress")}?.querySelector('[data-tasks-session]') != null`);
			await shot("10-started");
			await browser.wait(`document.querySelector('[data-tasks-session="done"]') !== null`);
			await shot("11-done");
			assert.equal(await browser.evaluate(`document.querySelector('[data-tasks-start]')`), null);

			await browser.click("[data-tasks-session]");
			await browser.wait(
				`!location.search.includes("local.tasks.app") && document.body.innerText.includes("On it.")`,
			);
			assert.ok(
				await browser.evaluate(`document.body.innerText.includes("Call the bank")`),
				"the session shows the task as its first message",
			);
			await shot("12-session");

			assert.deepEqual(await browser.leave(), []);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		});
	});
}
