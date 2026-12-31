// Dragging in a real page, checked on the server: tasks from the menu and from the Tasks board, moving, resizing and
// taking off, and an automation's next run. How to run it: world.ts.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, describe, it } from "node:test";
import type { TaskId } from "../../tasks/contract.ts";
import { addDays, dayKey } from "../dates.ts";
import type { AutomationId } from "../vendor/automation/contract.ts";
import { ahead, has, itemOf, MENU, openWorld, PANE, SKIP, says, type World } from "./world.ts";

const GRID = `${PANE} [data-calendar-grid]`;
/** A window whose pane has the menu at the left. */
const WIDE = { width: 2800, height: 900, phone: false } as const;
const GHOST = "[data-calendar-ghost]";
const FOLLOWER = "[data-calendar-follower]";
const DRAGGED = "[data-calendar-dragged]";
const SELECTED = "[data-calendar-selected]";
const ERROR = "[data-calendar-error]";
const TO_PLAN = '[data-calendar-section="toPlan"]';
/** In the page: what scrolls the hours. */
const AREA = 'document.querySelector("[data-calendar-axis]").parentElement.parentElement';
/** In the page: the next frame is drawn. */
const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

type Point = { readonly x: number; readonly y: number };

describe("dragging on the calendar", { skip: SKIP }, () => {
	let world: World;

	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: WIDE });
		await world.stage();
	});
	/** Seven days from today, from about 07:00, the pointer nowhere. */
	beforeEach(async () => {
		await mouse("mouseMoved", { x: 5, y: 5 }, 0);
		await world.open();
		await look("7");
		await waitCount("[data-calendar-day]", 7);
		await scrollTo(430);
	});
	after(() => world?.close());

	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const count = (selector: string) =>
		world.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
	const waitCount = (selector: string, wanted: number) =>
		world.browser.wait(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${wanted}`);
	const style = (selector: string, ...names: string[]) =>
		world.browser.evaluate<string[]>(
			`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return ${JSON.stringify(names)}.map((n) => s.getPropertyValue(n)); })()`,
		);
	const scrollTo = (top: number) => world.browser.evaluate(`void (${AREA}.scrollTop = ${top})`);
	const key = async (name: string) => {
		const event = { key: name, windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0), text: name };
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	const look = async (name: string) => {
		await world.browser.evaluate(`document.querySelector('${GRID}').parentElement.focus()`);
		await key(name);
	};
	const mouse = (type: string, { x, y }: Point, buttons: 0 | 1) =>
		world.browser.call("Input.dispatchMouseEvent", {
			type,
			x,
			y,
			buttons,
			button: type === "mouseMoved" && buttons === 0 ? "none" : "left",
			clickCount: type === "mouseMoved" ? 0 : 1,
		});
	const onDay = (days: number) => `${GRID} [data-calendar-day="${dayKey(new Date(ahead(days, 0)))}"]`;
	/** Where `hours` of a day are in the window. */
	const at = async (days: number, hours: number): Promise<Point> => {
		const { x, y, width } = await world.browser.box(onDay(days));
		return { x: Math.round(x + width / 2), y: Math.round(y + hours * 60) };
	};
	const middle = async (selector: string): Promise<Point> => {
		await world.browser.wait(has(selector));
		const { x, y, width, height } = await world.browser.box(selector);
		return { x: x + width / 2, y: y + height / 2 };
	};
	/** Presses at `from` long enough for a drag and goes to `to`, the button still down. */
	const pull = async (from: Point, to: Point, rest = 200) => {
		await mouse("mouseMoved", from, 0);
		await mouse("mousePressed", from, 1);
		await wait(rest);
		for (let step = 1; step <= 5; step++)
			await mouse(
				"mouseMoved",
				{ x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 },
				1,
			);
	};
	const wheel = ({ x, y }: Point, deltaY: number) =>
		world.browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, buttons: 1, deltaX: 0, deltaY });
	const finger = (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: Point[]) =>
		world.browser.call("Input.dispatchTouchEvent", { type, touchPoints });
	const release = (point: Point) => mouse("mouseReleased", point, 0);
	const ghostAt = async (days: number) => {
		const [column, ghost] = [
			await world.browser.box(onDay(days)),
			await world.browser.box(`${onDay(days)} ${GHOST}`),
		];
		return { top: Math.round(ghost.y - column.y), height: ghost.height, left: ghost.x - column.x };
	};
	const cardOf = async (task: TaskId) =>
		(await world.onBoard((board, ctx) => board.list({}, ctx))).find(({ id }) => id === task);
	/** Waits until the server has `task` planned like this. */
	const planned = async (task: TaskId, start: number | undefined, minutes = 30) => {
		const wanted = start === undefined ? undefined : { start, minutes };
		for (;;) {
			const plan = (await cardOf(task))?.plan;
			if (JSON.stringify(plan) === JSON.stringify(wanted)) return;
			await wait(50);
		}
	};
	const timingOf = async (thing: AutomationId) => {
		let timing: { readonly nextAt: number; readonly runs: number; readonly lastAt: number } | undefined;
		await world.editAutomation(thing, async (edit) => {
			timing = edit.timing.value;
		});
		assert.ok(timing);
		return timing;
	};
	/** Takes an automation off the calendar. */
	const pause = (thing: AutomationId) => world.editAutomation(thing, (edit, ctx) => edit.pause({}, ctx));
	const remove = async (...tasks: TaskId[]) => {
		for (const task of tasks) await world.onBoard((board, ctx) => board.remove({ task }, ctx));
	};
	/** Nothing of a drag is left, and it opened and selected nothing. */
	const over = async () => {
		await waitCount(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`, 0);
		await world.browser.evaluate(PAINTED);
		assert.equal(await count(SELECTED), 0);
		assert.doesNotMatch(await world.browser.evaluate<string>("location.pathname"), /\/(task|automation)\//);
	};

	// First, while there is nothing but the items of the pictures.
	it("D1 looks as the pictures of the owner's Calendar app", async () => {
		const { browser } = world;
		await browser.click(`[data-calendar-heading="${dayKey(addDays(new Date(), 2))}"]`);
		await browser.click("[data-calendar-switcher]");
		await browser.click('[data-calendar-switch="3day"]');
		await waitCount("[data-calendar-day]", 3);
		await scrollTo(470);
		await browser.evaluate(
			`[...document.querySelectorAll('${MENU} [data-calendar-item]')].find((row) => row.textContent.includes("Dark mode")).setAttribute("data-test-dark", "")`,
		);
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			await browser.wait(`matchMedia("(prefers-color-scheme: ${scheme})").matches`);
			const [row, hours] = [await middle("[data-test-dark]"), await at(2, 14.6)];
			const menu = { x: row.x - 60, y: row.y + 220 };
			await pull(row, menu);
			await browser.wait(has(FOLLOWER));
			await wait(250);
			await world.shotOfPane(`drag-ghost-${scheme}`);
			await mouse("mouseMoved", hours, 1);
			await browser.wait(has(GHOST));
			await wait(250);
			await world.shotOfPane(`drag-preview-${scheme}`);
			await browser.escape();
			await release(hours);
			await over();
		}
		await browser.colorScheme("light");
		world.clean();
	});

	it("D1 plans a task dragged from the menu", async () => {
		const { browser } = world;
		const id = await world.task("Paint the fence", { column: "review" });
		const row = `${MENU} ${TO_PLAN} ${itemOf("task", id)}`;
		// 09:08 snaps to 09:15, 09:07 to 09:00.
		const to = await at(3, 9);
		await pull(await middle(row), { ...to, y: to.y + 7 });
		await browser.wait(has(GHOST));
		assert.deepEqual(await ghostAt(3), { top: 541, height: 28, left: 5 });
		await mouse("mouseMoved", { ...to, y: to.y + 8 }, 1);
		await browser.wait(`document.querySelector("${GHOST}").style.top === "556px"`);
		assert.deepEqual(await ghostAt(3), { top: 556, height: 28, left: 5 });
		assert.equal(await count(GHOST), 1);
		assert.deepEqual(await style(GHOST, "border-top-style", "border-top-width", "border-top-left-radius"), [
			"dashed",
			"2px",
			"8px",
		]);
		assert.deepEqual(await style(row, "opacity"), ["0.4"]);
		await release({ ...to, y: to.y + 8 });
		await planned(id, ahead(3, 9.25));
		await browser.wait(`${has(`${onDay(3)} ${itemOf("task", id)}`)} && !${has(row)}`);
		await over();
		const card = await cardOf(id);
		assert.deepEqual([card?.column, card?.session], ["review", undefined]);
		assert.equal(await count(ERROR), 0);
		await remove(id);
		world.clean();
	});

	it("D3 moves a planned task with its length, held where it was grabbed", async () => {
		const { browser } = world;
		const id = await world.task("Build a shed", { plan: { start: ahead(4, 9), minutes: 90 } });
		const block = `${onDay(4)} ${itemOf("task", id)}`;
		await browser.wait(has(block));
		const [from, to] = [await at(4, 9.75), await at(5, 11.75)];
		await pull(from, to);
		await browser.wait(has(`${onDay(5)} ${GHOST}`));
		assert.deepEqual(await ghostAt(5), { top: 661, height: 88, left: 5 });
		assert.deepEqual(await style(block, "opacity"), ["0.4"]);
		assert.equal(await count(`${MENU} ${itemOf("task", id)}${DRAGGED}`), 1);
		assert.equal(await count(FOLLOWER), 0);
		await release(to);
		await planned(id, ahead(5, 11), 90);
		await browser.wait(has(`${onDay(5)} ${itemOf("task", id)}`));
		await over();

		// By its part after midnight, an hour down: it starts an hour later, on the day it started.
		await world.plan(id, { start: ahead(3, 23.5), minutes: 60 });
		await scrollTo(0);
		await browser.wait(has(`${onDay(4)} ${itemOf("task", id)}`));
		await pull(await at(4, 0.25), await at(4, 1.25));
		await browser.wait(has(`${onDay(4)} ${GHOST}`));
		assert.deepEqual(await ghostAt(4), { top: 31, height: 58, left: 5 });
		await release(await at(4, 1.25));
		await planned(id, ahead(4, 0.5), 60);
		await over();
		await remove(id);
		world.clean();
	});

	it("D3 scrolls the hours while a drag rests near their edge, and goes on when the task is changed meanwhile", async () => {
		const { browser } = world;
		const id = await world.task("Mow the lawn", { plan: { start: ahead(4, 9), minutes: 30 } });
		await browser.wait(has(`${onDay(4)} ${itemOf("task", id)}`));
		const area = await browser.evaluate<{ bottom: number }>(`${AREA}.getBoundingClientRect().toJSON()`);
		const edge = { x: (await at(4, 9)).x, y: area.bottom - 24 };
		const top = () => browser.evaluate<number>(`${AREA}.scrollTop`);
		const before = await top();
		await pull(await at(4, 9.25), edge);
		await world.plan(id, { start: ahead(4, 9), minutes: 60 });
		await browser.wait(`${AREA}.scrollTop + ${AREA}.clientHeight >= ${AREA}.scrollHeight - 1`);
		assert.ok((await top()) > before + 100);
		// At the day's end under a pointer at rest: 23:45, and as long as the task is now, into the next day.
		await browser.wait(`document.querySelector('${onDay(5)} ${GHOST}')?.getBoundingClientRect().height === 43`);
		await browser.escape();
		await release(edge);
		await over();
		assert.equal((await cardOf(id))?.plan?.start, ahead(4, 9));
		await remove(id);
		world.clean();
	});

	it("D3 lands where the preview is after a wheel scrolled the hours under a pointer at rest", async () => {
		const { browser } = world;
		const id = await world.task("Stack the wood", { plan: { start: ahead(4, 12) + 7 * 60_000, minutes: 60 } });
		const block = `${onDay(4)} ${itemOf("task", id)}`;
		const from = await middle(block);
		const to = { x: from.x, y: from.y + 50 };
		await pull(from, to);
		await browser.wait(`document.querySelector("${GHOST}")?.style.top === "781px"`);
		await wheel(to, 120);
		await browser.wait(`document.querySelector("${GHOST}").style.top === "901px"`);
		await release(to);
		await planned(id, ahead(4, 15), 60);
		await over();

		// An edge too.
		await scrollTo(550);
		await browser.wait(`document.querySelector('${block}').style.top === "901px"`);
		const edge = await middle(`${block} [data-calendar-resize="end"]`);
		const down = { ...edge, y: edge.y + 30 };
		await pull(edge, down, 0);
		await browser.wait(`document.querySelector('${block}').style.height === "88px"`);
		await wheel(down, 120);
		await browser.wait(`document.querySelector('${block}').style.height === "208px"`);
		await release(down);
		await planned(id, ahead(4, 15), 210);
		await over();
		await remove(id);
		world.clean();
	});

	it("D4 resizes a task by its end and by its start, never under 15 minutes", async () => {
		const { browser } = world;
		const id = await world.task("Rake the leaves", { plan: { start: ahead(4, 10), minutes: 60 } });
		const block = `${onDay(4)} ${itemOf("task", id)}`;
		const edge = (name: string) => `${block} [data-calendar-resize="${name}"]`;
		await browser.wait(has(edge("end")));
		const height = async (wanted: number) =>
			browser.wait(`document.querySelector('${block}').getBoundingClientRect().height === ${wanted}`);
		const drag = async (name: string, by: number, tall: number) => {
			const from = await middle(edge(name));
			const to = { x: from.x + 3, y: from.y + by };
			// At once: an edge needs no rest.
			await pull(from, to, 0);
			await height(tall);
			await release(to);
		};
		assert.deepEqual(await style(edge("end"), "height", "cursor"), ["8px", "ns-resize"]);
		await drag("end", 32, 88);
		await planned(id, ahead(4, 10), 90);
		await drag("start", -58, 148);
		await planned(id, ahead(4, 9), 150);
		await drag("start", 44, 103);
		await planned(id, ahead(4, 9.75), 105);
		// Past the other edge it stays 15 minutes, drawn 18 px high.
		await drag("end", -300, 18);
		await planned(id, ahead(4, 9.75), 15);
		await drag("start", 200, 18);
		await browser.evaluate(PAINTED);
		await planned(id, ahead(4, 9.75), 15);
		await over();
		// A press on an edge is one on the block.
		await browser.click(edge("end"));
		await waitCount(SELECTED, 2);
		await browser.escape();
		await remove(id);
		world.clean();
	});

	it("D5 takes a task off the calendar by dropping it on the menu", async () => {
		const { browser } = world;
		const id = await world.task("Sort the nails", { plan: { start: ahead(4, 9), minutes: 45 } });
		await browser.wait(has(`${onDay(4)} ${itemOf("task", id)}`));
		const { x, y, width } = await browser.box(MENU);
		const menu = { x: x + width / 2, y: y + 200 };
		await pull(await at(4, 9.4), menu);
		await browser.wait(has(FOLLOWER));
		assert.equal(await count(GHOST), 0);
		await release(menu);
		await planned(id, undefined);
		await browser.wait(
			`${has(`${MENU} ${TO_PLAN} ${itemOf("task", id)}`)} && !${has(`${GRID} ${itemOf("task", id)}`)}`,
		);
		await over();
		assert.equal((await cardOf(id))?.column, "backlog");
		await remove(id);
		world.clean();
	});

	it("D6 moves an automation's next run to tomorrow, its later runs follow, and those can't be dragged", async () => {
		const { browser } = world;
		const id = await world.automation("Water the plants", { first: ahead(3, 8), every: 1440 });
		const run = itemOf("automation", id);
		await browser.wait(`document.querySelectorAll('${GRID} ${run}').length === 4`);
		// A later run stays where it is.
		await pull(await at(5, 8.25), await at(1, 10.25));
		await browser.evaluate(PAINTED);
		assert.equal(await count(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`), 0);
		await release(await at(1, 10.25));
		assert.equal((await timingOf(id)).nextAt, ahead(3, 8));

		const to = await at(1, 10.25);
		await pull(await at(3, 8.25), to);
		await browser.wait(has(`${onDay(1)} ${GHOST}`));
		assert.deepEqual(await ghostAt(1), { top: 601, height: 28, left: 5 });
		assert.equal(await count(`${GRID} ${DRAGGED}`), 1);
		await release(to);
		await browser.wait(
			`document.querySelectorAll('${GRID} ${run}').length === 6 && ${has(`${onDay(1)} ${run}:not([data-calendar-computed])`)}`,
		);
		while ((await timingOf(id)).nextAt !== ahead(1, 10)) await wait(50);
		assert.equal((await timingOf(id)).runs, 0);
		await over();
		assert.equal(await count(ERROR), 0);
		await pause(id);
		world.clean();
	});

	it("D7 refuses a past time without running the automation, and shows the plugin's words for one over a year ahead", async () => {
		const { browser } = world;
		const id = await world.automation("Look for mail", { first: ahead(1, 9), every: 15 });
		const run = `${itemOf("automation", id)}:not([data-calendar-computed], [data-calendar-frequent])`;
		await browser.click("[data-calendar-previous]");
		await browser.wait(`${has(onDay(-1))} && ${has(`${onDay(1)} ${run}`)}`);
		await pull(await middle(`${onDay(1)} ${run}`), await at(-1, 9));
		await release(await at(-1, 9));
		await browser.wait(says(ERROR, "That time is over"));
		await over();
		await wait(300);
		assert.deepEqual(await timingOf(id).then(({ nextAt, runs, lastAt }) => [nextAt, runs, lastAt]), [
			ahead(1, 9),
			0,
			0,
		]);
		await browser.wait(has(`${onDay(1)} ${run}`));

		// From the menu, onto a month more than a year ahead.
		await look("m");
		for (let month = 0; month < 14; month++) await browser.click("[data-calendar-next]");
		await waitCount("[data-calendar-day]", 42);
		const cell = `${GRID} [data-calendar-day]:nth-child(25)`;
		await pull(await middle(`${MENU} ${itemOf("automation", id)}`), await middle(cell));
		await browser.wait(has(`${cell}${GHOST}`));
		await release(await middle(cell));
		await browser.wait(says(ERROR, "within a year"));
		await over();
		assert.deepEqual(await timingOf(id).then(({ nextAt, runs }) => [nextAt, runs]), [ahead(1, 9), 0]);
		await pause(id);
		world.clean();
	});

	it("D8 changes nothing when Escape ends a drag from the menu or a resize", async () => {
		const { browser } = world;
		const id = await world.task("Oil the door");
		const row = `${MENU} ${itemOf("task", id)}`;
		const to = await at(3, 9);
		await pull(await middle(row), to);
		await browser.wait(has(GHOST));
		await browser.escape();
		await waitCount(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`, 0);
		// The button is still down: nothing comes back.
		await mouse("mouseMoved", { ...to, y: to.y + 40 }, 1);
		await release(to);
		await over();
		assert.equal((await cardOf(id))?.plan, undefined);

		await world.plan(id, { start: ahead(3, 9), minutes: 60 });
		const block = `${onDay(3)} ${itemOf("task", id)}`;
		await browser.wait(has(block));
		const edge = await middle(`${block} [data-calendar-resize="end"]`);
		const height = `document.querySelector('${block}').getBoundingClientRect().height`;
		await pull(edge, { ...edge, y: edge.y + 60 }, 0);
		await browser.wait(`${height} === 118`);
		await browser.escape();
		await browser.wait(`${height} === 58`);
		await release({ ...edge, y: edge.y + 60 });
		await over();
		assert.deepEqual((await cardOf(id))?.plan, { start: ahead(3, 9), minutes: 60 });
		await remove(id);
		world.clean();
	});

	it("D9 plans at 09:00 on a day of a month, and keeps the time of a planned task", async () => {
		const { browser } = world;
		const open = await world.task("Call the plumber");
		const timed = await world.task("Visit the bank", { plan: { start: ahead(4, 7.5), minutes: 45 } });
		await look("m");
		await waitCount("[data-calendar-day]", 42);
		await browser.click("[data-calendar-next]");
		const day = await browser.evaluate<string>(
			`document.querySelectorAll('${GRID} [data-calendar-day]')[16].dataset.calendarDay`,
		);
		const days = Math.round((Date.parse(day) - Date.parse(dayKey(new Date()))) / 86_400_000);
		for (const [id, hours, minutes] of [
			[open, 9, 30],
			[timed, 7.5, 45],
		] as const) {
			await pull(await middle(`${MENU} ${itemOf("task", id)}`), await middle(onDay(days)));
			await browser.wait(has(`${onDay(days)}${GHOST}`));
			assert.equal(await count(GHOST), 1);
			// As in his month, the card says what is dragged.
			assert.equal(await browser.text(FOLLOWER), id === open ? "Call the plumber" : "Visit the bank");
			if (id === open) await world.shotOfPane("drag-month-light");
			await release(await middle(onDay(days)));
			await planned(id, ahead(days, hours), minutes);
			await browser.wait(has(`${onDay(days)} ${itemOf("task", id)}`));
			await over();
		}
		// From day to day by its entry, which is no press on the day.
		const chip = `${onDay(days)} ${itemOf("task", timed)}`;
		await pull(await middle(chip), await middle(onDay(days + 2)));
		await browser.wait(has(`${onDay(days + 2)}${GHOST}`));
		assert.deepEqual(await style(chip, "opacity"), ["0.5"]);
		await release(await middle(onDay(days + 2)));
		await planned(timed, ahead(days + 2, 7.5), 45);
		await over();
		assert.equal(await browser.evaluate(`document.querySelector('${GRID}').dataset.calendarView`), "month");
		await remove(open, timed);
		world.clean();
	});

	it("D10 shows the refusal for a task deleted during its drag, and goes on", async () => {
		const { browser } = world;
		const id = await world.task("Soon gone");
		const row = `${MENU} ${itemOf("task", id)}`;
		await pull(await middle(row), await at(3, 9));
		await browser.wait(has(GHOST));
		await remove(id);
		await waitCount(row, 0);
		await mouse("mouseMoved", await at(3, 10), 1);
		await release(await at(3, 10));
		await browser.wait(has(ERROR));
		assert.notEqual(await browser.text(ERROR), "");
		await over();
		assert.equal(await count(itemOf("task", id)), 0);

		const next = await world.task("Still here");
		await pull(await middle(`${MENU} ${itemOf("task", next)}`), await at(3, 10));
		await release(await at(3, 10));
		await planned(next, ahead(3, 10));
		await waitCount(ERROR, 0);
		await remove(next);
		world.clean();
	});

	it("D11 has a card of 240 by 32 beside the pointer over the menu, and none over the hours", async () => {
		const { browser } = world;
		const id = await world.task("Read a very long book about the history of calendars and clocks");
		const row = await middle(`${MENU} ${itemOf("task", id)}`);
		const beside = { x: Math.round(row.x) - 40, y: Math.round(row.y) - 60 };
		await pull(row, beside);
		await browser.wait(has(FOLLOWER));
		assert.deepEqual(await browser.box(FOLLOWER), { x: beside.x + 12, y: beside.y + 8, width: 240, height: 32 });
		assert.ok(await browser.evaluate(says(FOLLOWER, "Read a very long book")));
		assert.deepEqual(await style(FOLLOWER, "opacity", "border-top-left-radius", "pointer-events"), [
			"0.95",
			"8px",
			"none",
		]);
		await mouse("mouseMoved", { x: beside.x + 5, y: beside.y - 3 }, 1);
		await browser.wait(`document.querySelector("${FOLLOWER}").getBoundingClientRect().x === ${beside.x + 17}`);
		await mouse("mouseMoved", await at(3, 9), 1);
		await browser.wait(has(GHOST));
		assert.equal(await count(FOLLOWER), 0);
		await mouse("mouseMoved", beside, 1);
		await browser.wait(has(FOLLOWER));
		assert.equal(await count(GHOST), 0);
		await release(beside);
		await over();
		assert.equal((await cardOf(id))?.plan, undefined);
		await remove(id);
		world.clean();
	});

	it("D11 draws the card with what Pi Roam gives, no package of its own", async () => {
		const text = await readFile(new URL("../ghost.tsx", import.meta.url), "utf8");
		assert.match(text, /import \{ createPortal \} from "@earendil-works\/pi-roam\/v1\/web"/);
		assert.doesNotMatch(text, /from "react-dom/);
	});

	it("D12 takes a press that is short or does not travel as a press, and the end of a drag as none", async () => {
		const { browser } = world;
		const id = await world.task("Fix the lamp", { plan: { start: ahead(5, 9), minutes: 90 } });
		const block = `${onDay(5)} ${itemOf("task", id)}`;
		await browser.wait(has(block));
		const [from, near] = [await at(5, 9.5), await at(5, 10)];
		// The events' own times: a press of 40 ms that travels 30 px, and one that rests and goes 3 px.
		const seconds = Date.now() / 1000;
		for (const [type, point, buttons, timestamp] of [
			["mousePressed", from, 1, seconds],
			["mouseMoved", near, 1, seconds + 0.02],
			["mouseReleased", near, 0, seconds + 0.04],
		] as const)
			await browser.call("Input.dispatchMouseEvent", {
				type,
				...point,
				buttons,
				button: "left",
				clickCount: type === "mouseMoved" ? 0 : 1,
				timestamp,
			});
		await browser.wait(has(`${block}${SELECTED}`));
		assert.equal(await count(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`), 0);
		await browser.escape();
		await waitCount(SELECTED, 0);
		await wait(600);
		await pull(from, { x: from.x + 2, y: from.y + 2 }, 300);
		assert.equal(await count(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`), 0);
		await release({ x: from.x + 2, y: from.y + 2 });
		await browser.wait(has(`${block}${SELECTED}`));
		await browser.escape();
		await waitCount(SELECTED, 0);
		assert.deepEqual((await cardOf(id))?.plan, { start: ahead(5, 9), minutes: 90 });

		// Let go on itself: the release is no press on it.
		await wait(600);
		await pull(from, near);
		await browser.wait(has(GHOST));
		await release(near);
		await planned(id, ahead(5, 9.5), 90);
		await over();
		// Only the release itself is none: a press right after it counts, however busy the page is.
		await browser.evaluate(
			`document.addEventListener("pointerup", () => window.addEventListener("click", () => document.querySelector('${block} [data-calendar-check]').click(), { capture: true, once: true }), { capture: true, once: true })`,
		);
		await wait(600);
		await pull(near, from);
		await browser.wait(has(GHOST));
		await release(from);
		await planned(id, ahead(5, 9), 90);
		await browser.wait(has(`${block}[data-calendar-done]`));
		await over();
		// A selection stays through a drag; the next press works as ever.
		await browser.click(block);
		await browser.wait(has(`${block}${SELECTED}`));
		await remove(id);
		world.clean();
	});

	it("D12 leaves what a finger held without moving it where it is, and drags it once it moves", async () => {
		const { browser } = world;
		const start = ahead(4, 12) + 7 * 60_000;
		const id = await world.task("Wax the floor", { plan: { start, minutes: 60 } });
		const block = `${onDay(4)} ${itemOf("task", id)}`;
		const daily = await world.automation("Air the rooms", { first: ahead(1, 12) + 7 * 60_000 });
		for (const held of [block, `${onDay(1)} ${itemOf("automation", daily)}`]) {
			const from = await middle(held);
			await finger("touchStart", from);
			// Picked up: his card says so, and nothing says that it would land.
			await browser.wait(has(FOLLOWER));
			// A finger is never quite still.
			await finger("touchMove", { x: from.x + 2, y: from.y + 3 });
			await browser.evaluate(PAINTED);
			assert.equal(await count(GHOST), 0);
			await finger("touchEnd");
			await over();
		}
		// Near the edge the hours stay too.
		const area = await browser.evaluate<{ bottom: number }>(`${AREA}.getBoundingClientRect().toJSON()`);
		await scrollTo(430 + (await middle(block)).y - area.bottom + 15);
		const top = await browser.evaluate<number>(`${AREA}.scrollTop`);
		await finger("touchStart", await middle(block));
		await browser.wait(has(FOLLOWER));
		await wait(400);
		await finger("touchEnd");
		await over();
		assert.equal(await browser.evaluate(`${AREA}.scrollTop`), top);
		await wait(300);
		assert.deepEqual((await cardOf(id))?.plan, { start, minutes: 60 });
		assert.equal((await timingOf(daily)).nextAt, ahead(1, 12) + 7 * 60_000);

		await scrollTo(430);
		const from = await middle(block);
		await finger("touchStart", from);
		await browser.wait(has(FOLLOWER));
		await finger("touchMove", { x: from.x, y: from.y + 53 });
		await browser.wait(has(GHOST));
		await finger("touchEnd");
		await planned(id, ahead(4, 13), 60);
		await over();
		assert.equal(await count(ERROR), 0);
		await remove(id);
		await pause(daily);
		world.clean();
	});

	// Last: another window, with the board in a pane under the calendar's.
	describe("a card of the Tasks board in another pane", () => {
		const card = (id: string) => `[data-tasks-card="${id}"]`;
		before(async () => {
			const { browser, page, chat } = world;
			await browser.size({ width: 1600, height: 900, phone: false });
			for (const pane of ["local.calendar.pane", "local.tasks.pane"])
				await page.open(`/at/w/${chat}/-/~side/${pane}?app=pi.coding.app`);
			await browser.wait(has('[data-pane-tab="side:local.tasks.pane"]'));
			await browser.drag('[data-pane-tab="side:local.tasks.pane"]', 1300, 860);
			await browser.wait(`${has(PANE)} && ${has("[data-tasks-card]")}`);
		});
		beforeEach(async () => {
			await world.still();
			await look("4");
			await waitCount("[data-calendar-day]", 4);
			await scrollTo(530);
		});
		const show = (id: string) =>
			world.browser.evaluate(`document.querySelector('${card(id)}').scrollIntoView({ block: "center" })`);

		it("D2 plans it where it is dropped, with the same preview, and no other of its name", async () => {
			const { browser } = world;
			const other = await world.task("Twice there");
			const id = await world.task("Twice there", { column: "review" });
			await browser.wait(`${has(card(id))} && ${has(card(other))} && ${has(`${MENU} ${itemOf("task", id)}`)}`);
			await show(id);
			const to = await at(2, 9.5);
			await world.dragNative(card(id), to.x, to.y, has(GHOST), async () => {
				assert.deepEqual(await ghostAt(2), { top: 571, height: 28, left: 5 });
				assert.equal(await count(GHOST), 1);
				assert.equal(await count(FOLLOWER), 0);
				await world.shot("drag-board-light");
			});
			await planned(id, ahead(2, 9.5));
			await browser.wait(has(`${onDay(2)} ${itemOf("task", id)}`));
			await over();
			assert.equal((await cardOf(other))?.plan, undefined);
			assert.deepEqual([(await cardOf(id))?.column, (await cardOf(id))?.session], ["review", undefined]);
			await remove(id, other);
			world.clean();
		});

		it("D8 changes nothing when Escape ends its drag, over the hours or beside them", async () => {
			const { browser } = world;
			const id = await world.task("Put it back");
			await browser.wait(`${has(card(id))} && ${has(`${MENU} ${itemOf("task", id)}`)}`);
			await show(id);
			// Chromium without a window holds the keys back until the drop. What the page hears instead: from a browser the
			// end of the drag, from one that passes the key on that key.
			const hearEscape = (heard: "keydown" | "dragend") =>
				browser.evaluate(
					heard === "keydown"
						? `void document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))`
						: `void document.querySelector('${card(id)}').dispatchEvent(new DragEvent("dragend", { bubbles: true }))`,
				);
			const to = await at(2, 9.5);
			await world.dragNative(card(id), to.x, to.y, has(GHOST), async () => {
				await hearEscape("keydown");
				await waitCount(`${GHOST}, ${FOLLOWER}, ${DRAGGED}`, 0);
				await mouse("mouseMoved", { ...to, y: to.y + 1 }, 1);
				await wait(100);
				assert.equal(await count(GHOST), 0);
			});
			await over();
			await show(id);
			const head = await middle("[data-calendar-title]");
			await world.dragNative(card(id), head.x, head.y, has(FOLLOWER), async () => {
				const box = await browser.box(FOLLOWER);
				assert.deepEqual([box.width, box.height], [240, 32]);
				await hearEscape("dragend");
				await waitCount(FOLLOWER, 0);
			});
			await over();
			assert.equal((await cardOf(id))?.plan, undefined);
			await remove(id);
			world.clean();
		});
	});
});
