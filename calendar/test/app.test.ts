// The calendar's app in a real page: its place beside the chat, the menu of everything planned, what opens in its tab,
// and what it says when one of the two plugins it shows is missing. How to run it: world.ts.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { TaskId } from "../../tasks/contract.ts";
import { dayKey } from "../dates.ts";
import type { AutomationId } from "../vendor/automation/contract.ts";
import { ahead, has, itemOf, MENU, openWorld, PANE, SKIP, says, type World, type WorldOptions } from "./world.ts";

const COMPOSER = '[role="textbox"][aria-label="Message"]';
const SETTINGS = `${PANE} [data-automation-settings]`;
const section = (name: "planned" | "toPlan" | "quiet") => `${MENU} [data-calendar-section="${name}"]`;
const tabSays = (words: string) =>
	`[...document.querySelectorAll('[role="tab"]')].some((tab) => tab.textContent.includes(${JSON.stringify(words)}))`;
/** The items lit though the pointer is not on them and the focus is not in them. */
const WRONGLY_LIT = `[...document.querySelectorAll("[data-lit]")].filter((e) => !e.matches(":hover, :focus-within")).length`;

/** Presses the last button whose words begin with "Delete" in `inside`. */
async function pressDelete({ browser }: World, inside: string) {
	const last = `[...document.querySelectorAll(${JSON.stringify(inside)})].filter((b) => b.checkVisibility() && /^Delete/.test(b.textContent.trim())).at(-1)`;
	await browser.wait(`${last} !== undefined`);
	await browser.evaluate(
		`(() => { document.querySelector("[data-test-delete]")?.removeAttribute("data-test-delete"); ${last}.setAttribute("data-test-delete", ""); })()`,
	);
	await browser.click("[data-test-delete]");
}

describe("the calendar beside the chat", { skip: SKIP }, () => {
	let world: World;
	let write: TaskId;
	let sort: TaskId;
	let done: TaskId;
	let look: AutomationId;
	let paused: AutomationId;

	before(async () => {
		world = await openWorld();
		write = await world.task("Write the report", { plan: { start: ahead(1, 15), minutes: 60 } });
		await world.task("Call the bank", { plan: { start: ahead(2, 9), minutes: 30 } });
		sort = await world.task("Sort the photos");
		done = await world.task("Answer Kim", { column: "done", plan: { start: ahead(1, 10), minutes: 30 } });
		look = await world.automation("Look through issues", { first: ahead(1, 14), every: 360 });
		paused = await world.automation("Check the build", { first: ahead(1, 8) });
		await world.editAutomation(paused, (edit, ctx) => edit.pause({}, ctx));
	});
	beforeEach(() => world.open());
	after(() => world?.close());

	it("A1 opens beside the chat from its address, right after Tasks in the list of apps", async () => {
		const { browser } = world;
		await browser.wait(`document.querySelector('${COMPOSER}')?.checkVisibility() === true`);
		await browser.wait(`${has("[data-calendar-grid]")} && ${tabSays("Calendar")}`);
		const facet = await readFile(join(world.bundle, "calendar/web.tsx"), "utf8");
		assert.match(facet, /bundleApp: \{ order: 15 \}/);
		const { chord } = JSON.parse(await readFile(join(import.meta.dirname, "../../package.json"), "utf8"));
		assert.equal(chord.plugins.indexOf("calendar"), chord.plugins.indexOf("tasks") + 1);
		world.clean();
	});

	it("A2 lists a planned task and a planned automation under their days, by time", async () => {
		const { browser } = world;
		await browser.wait(`document.querySelectorAll('${section("planned")} [data-calendar-item]').length === 3`);
		await browser.wait(says(itemOf("automation", look, MENU), "Every 6 hours"));
		await browser.wait(says(itemOf("automation", look, MENU), "Issues"));
		const listed = await browser.evaluate<[string, string[]][]>(
			`[...document.querySelectorAll('${section("planned")} [data-calendar-heading]')].map((h) => [h.dataset.calendarHeading, ` +
				`[...h.closest("section").querySelectorAll("[data-calendar-item]")].map((i) => i.dataset.calendarItem)])`,
		);
		assert.deepEqual(
			listed.map(([day, items]) => [day, items.length]),
			[
				[dayKey(new Date(ahead(1, 0))), 2],
				[dayKey(new Date(ahead(2, 0))), 1],
			],
		);
		assert.deepEqual(listed[0]?.[1], [`automation:${look}`, `task:${write}`]);
		const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "numeric" }).format(ahead(1, 15));
		assert.ok((await browser.text(itemOf("task", write, MENU))).includes(time));

		// A press on a day shows that day.
		await browser.click(`[data-calendar-heading="${dayKey(new Date(ahead(2, 0)))}"]`);
		const day = new Date(ahead(2, 0)).toLocaleDateString("en-US", { month: "short", day: "numeric" });
		await browser.wait(
			`document.querySelector("[data-calendar-grid]").getAttribute("aria-label").includes(${JSON.stringify(day)})`,
		);
		world.clean();
	});

	it("A3 has tasks without a date under To plan, paused automations apart and done tasks nowhere", async () => {
		const { browser } = world;
		await browser.wait(has(itemOf("task", sort, section("toPlan"))));
		await browser.wait(says(itemOf("automation", paused, section("quiet")), "paused"));
		assert.equal(await browser.evaluate(has(itemOf("task", done))), false);
		assert.equal(await browser.evaluate(`document.querySelectorAll('${MENU} [data-calendar-item]').length`), 5);
		// A group folds.
		await browser.click(`${section("toPlan")} [aria-expanded="true"]`);
		await browser.wait(`!${has(itemOf("task", sort))}`);
		await world.shot("menu-folded");
		world.clean();
	});

	it("A4 makes an automation in this chat and opens it in the same tab; back leads to the calendar", async () => {
		const { browser } = world;
		await browser.click("[data-calendar-new]");
		await browser.wait(has("[data-automation-make]"));
		await browser.type("[data-automation-task-field]", "Read the news");
		await browser.wait('document.querySelector("[data-things-make-go]")?.disabled === false');
		await browser.click("[data-things-make-go]");
		await browser.wait(has(SETTINGS));
		await browser.wait(tabSays("Calendar · Read the news"));
		assert.match(await browser.evaluate<string>("location.pathname"), new RegExp(`${world.chat}/.*/automation/`));
		await world.shot("automation-open");
		await browser.click("[data-calendar-back]");
		await browser.wait(says(MENU, "Read the news"));
		await browser.wait(`!${tabSays("Read the news")}`);
		world.clean();
	});

	it("A5 opens an automation with all there is to set, and goes back when it is deleted", async () => {
		const { browser } = world;
		const news = await world.automation("Water the plants", { first: ahead(3, 7) });
		await browser.wait(has(itemOf("automation", news, MENU)));
		await browser.click(itemOf("automation", news, MENU));
		await browser.wait(has(SETTINGS));
		for (const part of ["[data-automation-task]", "[data-automation-paused]", "[data-automation-run]"])
			await browser.wait(has(`${SETTINGS} ${part}`));
		await browser.wait(says(SETTINGS, "Repeats"));
		await browser.wait(has(COMPOSER));
		await pressDelete(world, `${PANE} button`);
		await pressDelete(world, '[role="dialog"] button, [role="alertdialog"] button');
		await browser.wait(has(MENU));
		await browser.wait(`!${has(itemOf("automation", news))}`);
		world.clean();
	});

	it("A6 opens a task in the same tab with its form, by a press and by its address", async () => {
		const { browser } = world;
		await browser.click(itemOf("task", sort, MENU));
		const title = (words: string) =>
			`document.querySelector('${PANE} [data-tasks-title]')?.value === ${JSON.stringify(words)}`;
		await browser.wait(title("Sort the photos"));
		await browser.wait(tabSays("Calendar · Sort the photos"));
		await browser.reload();
		await browser.wait(title("Sort the photos"));
		await world.shot("task-open");
		await browser.type("[data-tasks-title]", " today");
		await browser.click("[data-tasks-save]");
		await browser.wait(says(itemOf("task", sort, MENU), "Sort the photos today"));

		// Deleted by someone else while it is open, it leaves the calendar, also when it is opened again by Back.
		const gone = await world.task("Soon gone");
		await browser.wait(has(itemOf("task", gone, MENU)));
		await browser.click(itemOf("task", gone, MENU));
		await browser.wait(title("Soon gone"));
		await world.onBoard((board, ctx) => board.remove({ task: gone }, ctx));
		await browser.wait(has(MENU));
		assert.doesNotMatch(await browser.evaluate<string>("location.pathname"), /\/task\//);
		world.clean();
	});

	it("A7 leaves the Automations section no room in the left sidebar", async () => {
		const { browser } = world;
		await browser.wait(has("[data-automation-section]"));
		assert.equal(
			await browser.evaluate(
				'document.querySelector("[data-automation-section]").closest("[data-coding-section]").getClientRects().length',
			),
			0,
		);
		world.clean();
	});

	it("A10 shows a plan made elsewhere without a reload, and takes a task off the calendar", async () => {
		const { browser } = world;
		await browser.wait(has(itemOf("task", sort, section("toPlan"))));
		await world.plan(sort, { start: ahead(4, 11), minutes: 45 });
		await browser.wait(has(itemOf("task", sort, section("planned"))));
		await browser.click(`${itemOf("task", sort, MENU)} [data-calendar-unplan]`);
		await browser.wait(has(itemOf("task", sort, section("toPlan"))));
		await browser.wait(`!${has(itemOf("task", sort, section("planned")))}`);
		const cards = () => world.onBoard((board, ctx) => board.list({}, ctx));
		while ((await cards()).find(({ id }) => id === sort)?.plan !== undefined) await browser.evaluate("1");

		assert.equal(await browser.evaluate(has("[data-calendar-error]")), false);
		world.clean();
	});

	it("A10 shows a change at once, and says why it was refused", async () => {
		const { browser } = world;
		// Everything the page sends waits while `held` is a list.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `{ const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) {
				if (window.held) window.held.push(() => send.call(this, data)); else send.call(this, data); }; }`,
		});
		const id = await world.task("Pay the rent", { plan: { start: ahead(1, 9), minutes: 30 } });
		await world.open();
		await browser.wait(has(itemOf("task", id, section("planned"))));
		await browser.evaluate("void (window.held = [])");
		await browser.click(`${itemOf("task", id, MENU)} [data-calendar-unplan]`);
		await browser.wait(has(itemOf("task", id, section("toPlan"))));
		assert.equal(await browser.evaluate(has("[data-calendar-error]")), false);
		// Deleted meanwhile, the board has nothing to change.
		await world.onBoard((board, ctx) => board.remove({ task: id }, ctx));
		await browser.evaluate(
			"(() => { const all = window.held; window.held = undefined; for (const go of all) go(); })()",
		);
		await browser.wait(`document.querySelector("[data-calendar-error]")?.textContent.trim().length > 0`);
		await browser.wait(`!${has(itemOf("task", id))}`);
		await world.shot("refused");
		world.clean();
	});

	it("A12 leaves nothing lit when what was hovered or focused goes away", async () => {
		const { browser } = world;
		const row = itemOf("task", sort, section("planned"));
		const moved = has(itemOf("task", sort, section("toPlan")));
		await browser.wait(moved);
		const lit = (selector: string) => has(`${selector}[data-lit]`);
		for (const by of ["mouse", "key"] as const) {
			await world.plan(sort, { start: ahead(4, 11), minutes: 45 });
			await browser.wait(has(row));
			if (by === "mouse") {
				await world.hover(row);
				await browser.wait(lit(row));
				await browser.click(`${row} [data-calendar-unplan]`);
			} else {
				await world.hover(COMPOSER);
				await browser.wait(`document.querySelectorAll("[data-lit]").length === 0`);
				await browser.evaluate(`document.querySelector('${row} [data-calendar-unplan]').focus()`);
				await browser.wait(lit(row));
				await browser.enter();
			}
			await browser.wait(moved);
			await browser.wait(`${WRONGLY_LIT} === 0`);
		}
		// Elsewhere it is planned and unplanned again while the pointer rests on its row.
		await world.hover(itemOf("task", sort, section("toPlan")));
		await browser.wait(lit(itemOf("task", sort, section("toPlan"))));
		await world.plan(sort, { start: ahead(4, 11), minutes: 45 });
		await browser.wait(has(row));
		await browser.wait(`${WRONGLY_LIT} === 0`);
		await world.plan(sort, null);
		await browser.wait(moved);
		await browser.wait(`${WRONGLY_LIT} === 0`);
		world.clean();
	});

	it("A13 keeps a long menu to its share of the pane, and New automation in view", async () => {
		const { browser } = world;
		for (let count = 0; count < 40; count++) await world.task(`Errand ${count}`);
		await browser.wait(`document.querySelectorAll('${section("toPlan")} [data-calendar-item]').length >= 40`);
		const wide = { width: 2400, height: 900, phone: false };
		for (const [name, viewport] of Object.entries({ desktop: world.viewport, phone: PHONE, wide })) {
			await browser.size(viewport);
			await world.open();
			await browser.wait(`document.querySelectorAll('${section("toPlan")} [data-calendar-item]').length >= 40`);
			await world.shot(`long-menu-${name}`);
			const sizes = await browser.evaluate<Record<"pane" | "menu" | "grid" | "make", DOMRect> & Scrolls>(
				`(() => { const box = (s) => document.querySelector(s).getBoundingClientRect().toJSON(); ` +
					`const pane = document.querySelector('${PANE}'); const host = pane.parentElement; ` +
					`const scroll = document.querySelector('[data-calendar-section]').parentElement; ` +
					`scroll.scrollTop = 1e6; ` +
					`return { pane: box('${PANE}'), menu: box('${MENU}'), grid: box("[data-calendar-grid]"), make: box("[data-calendar-new]"), ` +
					`scrolled: scroll.scrollTop, outside: host.scrollHeight - host.clientHeight, across: pane.scrollWidth - pane.clientWidth }; })()`,
			);
			const { pane, menu, grid, make, scrolled, outside, across } = sizes;
			assert.ok(pane.bottom <= viewport.height + 1 && pane.height > 300, `${name}: the pane fits ${pane.bottom}`);
			assert.deepEqual([outside, across], [0, 0], `${name}: only the menu scrolls`);
			assert.ok(scrolled > 100, `${name}: it does`);
			assert.ok(make.bottom <= pane.bottom + 1 && make.top >= menu.top, `${name}: New automation is in view`);
			if (pane.width < 720) {
				assert.ok(menu.height <= pane.height * 0.4 + 1, `${name}: ${menu.height} of ${pane.height}`);
				assert.ok(grid.bottom <= menu.top + 1 && grid.height > 0, `${name}: the calendar above`);
			} else {
				assert.equal(menu.width, 260, name);
				assert.ok(menu.left === pane.left && grid.left >= menu.right, `${name}: the menu at the left`);
			}
			assert.equal(pane.width >= 720, name === "wide", `${name}: ${pane.width}`);
		}
		world.clean();
	});
});

type Scrolls = { scrolled: number; outside: number; across: number };

/** Runs `test` in a world of its own. */
async function within(options: WorldOptions, test: (world: World) => Promise<void>) {
	const world = await openWorld(options);
	try {
		await test(world);
		world.clean();
	} finally {
		await world.close();
	}
}

it("A8 shows the tasks without the Automation plugin, and says what is missing", { skip: SKIP }, () =>
	within({ automation: false }, async ({ browser, task, shot }) => {
		const id = await task("Write the report", { plan: { start: ahead(1, 15), minutes: 60 } });
		await browser.wait(has(itemOf("task", id, section("planned"))));
		await browser.wait(says('[data-calendar-missing="automations"]', "Automation plugin"));
		assert.equal(await browser.evaluate(has("[data-calendar-new]")), false);
		assert.equal(await browser.evaluate(has('[data-calendar-missing="tasks"]')), false);
		await shot("no-automations");
	}),
);

it("A9 shows the automations without Tasks, and says what is missing", { skip: SKIP }, () =>
	within({ bundle: "calendar" }, async ({ browser, automation, open, shot }) => {
		const id = await automation("Look through issues", { first: ahead(1, 14) });
		await browser.wait(has(itemOf("automation", id, section("planned"))));
		await browser.wait(says('[data-calendar-missing="tasks"]', "Tasks plugin"));
		assert.equal(await browser.evaluate(has('[data-calendar-missing="automations"]')), false);
		await shot("no-tasks");
		// Nor is the address of a task left blank.
		await open("task", "gone");
		await browser.wait(says('[data-calendar-missing="tasks"]', "Tasks plugin"));
		await browser.click("[data-calendar-back]");
		await browser.wait(has(MENU));
	}),
);

it("A11 works in the whole bundle with no node_modules at all beside the Automation plugin", { skip: SKIP }, () =>
	within({ bundle: "all", colorScheme: "dark" }, async (world) => {
		const { browser, bundle, stage, shot } = world;
		// Nor would it find one: it names no package but Pi's own and React.
		for (const file of await readdir(join(bundle, "calendar"), { recursive: true })) {
			if (!/\.tsx?$/.test(file)) continue;
			const text = await readFile(join(bundle, "calendar", file), "utf8");
			for (const [, from] of text.matchAll(/\bfrom "([^".][^"]*)"/g))
				assert.match(from ?? "", /^(@earendil-works\/(pi-roam|elanor-react)|react)(\/|$)/, file);
		}
		await stage();
		await browser.wait(`document.querySelectorAll('${section("planned")} [data-calendar-item]').length === 10`);
		await browser.wait(says(MENU, "Write the release notes"));
		await browser.wait(says(MENU, "Look through issues"));
		await shot("bundle-dark");
	}),
);
