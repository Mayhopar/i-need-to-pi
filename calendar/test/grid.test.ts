// The days by the hour in a real page: blocks at their time, the current time, hover on either side, the checkbox,
// selection and its keys, and the measures of the owner's Calendar app. How to run it: world.ts.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, beforeEach, describe, it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { TaskId } from "../../tasks/contract.ts";
import { addDays, dayKey, wallMinutes } from "../dates.ts";
import { boxOf } from "../geometry.ts";
import { ahead, has, itemOf, MENU, openWorld, PANE, SKIP, says, type World } from "./world.ts";

const GRID = `${PANE} [data-calendar-grid]`;
/** A window whose pane has the menu at the left. */
const WIDE = { width: 2800, height: 900, phone: false } as const;
/** In the page: the next frame is drawn. */
const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";
const LIT = "[data-lit]";
const SELECTED = "[data-calendar-selected]";
const NOW = "[data-calendar-now]";
/** In the page: what scrolls the hours. */
const AREA = 'document.querySelector("[data-calendar-axis]").parentElement.parentElement';

type Box = { x: number; y: number; width: number; height: number };

describe("the days by the hour", { skip: SKIP }, () => {
	let world: World;

	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: WIDE });
		await world.stage();
	});
	/** Seven days from today, as someone who chose them. */
	beforeEach(async () => {
		const { browser } = world;
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
		await world.open();
		await look("7");
		await browser.wait(`document.querySelectorAll("[data-calendar-day]").length === 7`);
	});
	after(() => world?.close());

	const count = (selector: string) =>
		world.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
	const waitCount = (selector: string, wanted: number) =>
		world.browser.wait(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${wanted}`);
	const style = (selector: string, ...names: string[]) =>
		world.browser.evaluate<string[]>(
			`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return ${JSON.stringify(names)}.map((n) => s.getPropertyValue(n)); })()`,
		);
	const onDay = (at: number) => `${GRID} [data-calendar-day="${dayKey(new Date(at))}"]`;
	const key = async (name: string, code: number, text?: string) => {
		const event = { key: name, windowsVirtualKeyCode: code };
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...(text ? { text } : {}) });
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	/** Presses one of the calendar's view keys, with the focus in its pane. */
	const look = async (name: string) => {
		await world.browser.evaluate(`document.querySelector('${GRID}').parentElement.focus()`);
		await key(name, name.toUpperCase().charCodeAt(0), name);
	};
	const mouse = (type: string, x: number, y: number, clickCount = 0) =>
		world.browser.call("Input.dispatchMouseEvent", {
			type,
			x,
			y,
			clickCount,
			button: type === "mouseMoved" ? "none" : "left",
		});
	const doublePress = async (selector: string) => {
		await world.hover(selector);
		const { x, y, width, height } = await world.browser.box(selector);
		for (const clicks of [1, 2])
			for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, x + width / 2, y + height / 2, clicks);
	};
	/** Presses where no block is: the last hour of a day no case plans anything on. */
	const pressNothing = async () => {
		await world.browser.evaluate(`void (${AREA}.scrollTop = 1e6)`);
		const { x, y, width, height } = await world.browser.box(onDay(ahead(0, 0)));
		for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, x + width / 2, y + height - 6, 1);
	};
	/** Exactly the elements of `item` are lit, `blocks` of them on the calendar. */
	const litAlone = async (item: string, blocks: number) => {
		await waitCount(`${GRID} ${item}${LIT}`, blocks);
		await waitCount(`${MENU} ${item}${LIT}`, 1);
		await waitCount(LIT, blocks + 1);
		await waitCount(`${GRID} ${item}`, blocks);
	};
	const columnOf = async (task: TaskId) =>
		(await world.onBoard((board, ctx) => board.list({}, ctx))).find(({ id }) => id === task)?.column;
	const inColumn = async (task: TaskId, column: string) => {
		while ((await columnOf(task)) !== column) await world.browser.evaluate("1");
	};
	/** The contrast of `selector`'s words with what is painted behind them, as WCAG counts it. */
	const contrast = (selector: string) =>
		world.browser.evaluate<number>(`(() => {
			const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
			const rgba = (color) => { pixel.clearRect(0, 0, 1, 1); pixel.fillStyle = color; pixel.fillRect(0, 0, 1, 1);
				const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data; return [[r, g, b], a / 255]; };
			const mix = (under, over, share) => under.map((part, i) => part + (over[i] - part) * share);
			const chain = []; for (let e = document.querySelector(${JSON.stringify(selector)}); e; e = e.parentElement) chain.unshift(getComputedStyle(e));
			const paint = (index, behind) => { const s = chain[index]; const fill = mix(behind, ...rgba(s.backgroundColor));
				const [words, ground] = index === chain.length - 1 ? [mix(fill, ...rgba(s.color)), fill] : paint(index + 1, fill);
				return [mix(behind, words, s.opacity), mix(behind, ground, s.opacity)]; };
			const light = (c) => c.map((v) => v / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
				.reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
			const [a, b] = paint(0, [255, 255, 255]).map(light); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); })()`);
	/** The current time is in the middle of the hours in view. */
	const inTheMiddle = async (name: string) => {
		const seen = await world.browser.evaluate<{ line: number; middle: number; top: number; end: number }>(
			`(() => { const area = ${AREA}; const a = area.getBoundingClientRect(); const l = document.querySelector("${NOW}").getBoundingClientRect(); ` +
				"return { line: l.top + l.height / 2, middle: a.top + a.height / 2, top: area.scrollTop, end: area.scrollHeight - area.clientHeight - area.scrollTop }; })()",
		);
		const off = seen.line - seen.middle;
		// As near as the day's ends allow.
		assert.ok(
			Math.abs(off) <= 2 || (off < 0 && seen.top <= 1) || (off > 0 && seen.end <= 1),
			`${name}: ${JSON.stringify(seen)}`,
		);
	};
	/** Neither selected nor opened. */
	const untouched = async () => {
		assert.equal(await count(SELECTED), 0);
		assert.doesNotMatch(await world.browser.evaluate<string>("location.pathname"), /\/(task|automation)\//);
	};

	// First, while there is nothing but the items of the pictures.
	it("G11 looks as the pictures of the owner's Calendar app", async () => {
		const { browser } = world;
		const day = dayKey(addDays(new Date(), 2));
		await browser.click(`[data-calendar-heading="${day}"]`);
		const show = async (name: string) => {
			await look(name);
			await browser.evaluate(`void (${AREA}.scrollTop = 470)`);
		};
		const idOf = async (title: string) =>
			itemOf(
				"task",
				(await world.onBoard((board, ctx) => board.list({}, ctx))).find((c) => c.title === title)?.id ?? "",
			);
		const review = await idOf("Review the invoice page");
		const plan = await idOf("Plan the week");
		await browser.click("[data-calendar-switcher]");
		await browser.click('[data-calendar-switch="3day"]');
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			await browser.wait(`matchMedia("(prefers-color-scheme: ${scheme})").matches`);
			await browser.evaluate(`void (${AREA}.scrollTop = 470)`);
			await waitCount("[data-calendar-day]", 3);
			await waitCount(LIT, 0);
			await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
			await world.shotOfPane(`grid-3days-${scheme}`);
			await world.hover(`${GRID} ${plan}`);
			await browser.wait(has(`${MENU} ${plan}${LIT}`));
			await browser.evaluate("new Promise((done) => setTimeout(done, 200))");
			await world.shotOfPane(`grid-hover-block-${scheme}`);
			await browser.click(`${GRID} ${review}`);
			await mouse("mouseMoved", 5, 5);
			await waitCount(LIT, 0);
			await waitCount(SELECTED, 2);
			await browser.evaluate("new Promise((done) => setTimeout(done, 200))");
			await world.shotOfPane(`grid-selected-${scheme}`);
			await browser.escape();
			await waitCount(SELECTED, 0);
		}
		await browser.colorScheme("light");
		await show("w");
		await waitCount("[data-calendar-day]", 7);
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		await world.shotOfPane("grid-week-light");
		world.clean();
	});

	it("G1 draws a planned task and a planned automation as blocks at their day and time", async () => {
		const { browser } = world;
		const task = await world.task("Paint the fence", { plan: { start: ahead(3, 9.25), minutes: 75 } });
		const night = await world.task("Night train", { plan: { start: ahead(3, 23), minutes: 120 } });
		const automation = await world.automation("Water the plants", { first: ahead(3, 11), every: 0 });
		const places = [
			[itemOf("task", task), 3, 555, 630],
			[itemOf("automation", automation), 3, 660, 690],
			// Over midnight it is on both days.
			[itemOf("task", night), 3, 1380, 1440],
			[itemOf("task", night), 4, 0, 60],
		] as const;
		for (const [item, days, from, to] of places) {
			const day = onDay(ahead(days, 0));
			await browser.wait(has(`${day} ${item}`));
			const [column, block] = [await browser.box(day), await browser.box(`${day} ${item}`)];
			const { top, height } = boxOf({ from, to });
			assert.ok(Math.abs(block.y - column.y - top) <= 1, `${item} from ${from}: ${block.y - column.y}`);
			assert.ok(Math.abs(block.height - height) <= 1, `${item} from ${from}: ${block.height} high`);
			assert.ok(block.x >= column.x && block.x + block.width <= column.x + column.width, item);
		}
		assert.equal(await count(`${GRID} ${itemOf("task", task)}`), 1);
		assert.ok(await browser.evaluate(says(`${GRID} ${itemOf("task", task)}`, "Paint the fence")));
		assert.ok(await browser.evaluate(says(`${GRID} ${itemOf("task", task)}`, "09:15 AM")));
		// Half an hour has no room for its time.
		assert.equal(await browser.text(`${GRID} ${itemOf("automation", automation)}`), "Water the plants");
		for (const id of [task, night]) await world.onBoard((board, ctx) => board.remove({ task: id }, ctx));
		world.clean();
	});

	it("G2 has a column under each head, and the current time where today is, in the middle when opened", async () => {
		const { browser } = world;
		await inTheMiddle("seven days");
		await world.shotOfPane("grid-now-light");
		for (const [name, days] of [
			["d", 1],
			["w", 7],
			["9", 9],
			["3", 3],
		] as const) {
			await look(name);
			await waitCount("[data-calendar-day]", days);
			const boxes = (attribute: string) =>
				browser.evaluate<[string, number, number][]>(
					`[...document.querySelectorAll("[${attribute}]")].map((e) => { const r = e.getBoundingClientRect(); return [e.getAttribute("${attribute}"), r.left, r.right]; })`,
				);
			const [heads, columns] = [await boxes("data-calendar-head"), await boxes("data-calendar-day")];
			assert.deepEqual(columns, heads, name);
			assert.equal(await count(NOW), 1, name);
		}
		// At the time the axis says, over all of the days.
		const axis = await browser.box("[data-calendar-axis]");
		const line = await browser.box(NOW);
		const minutes = wallMinutes(Date.now());
		assert.ok(Math.abs(line.y + line.height / 2 - axis.y - minutes) <= 2, `${line.y - axis.y} at ${minutes}`);
		await look("d");
		await waitCount("[data-calendar-day]", 1);
		await browser.click("[data-calendar-next]");
		await waitCount(NOW, 0);
		await browser.click("[data-calendar-today]");
		await waitCount(NOW, 1);
		// Where the person scrolled it, it stays, also after something was open.
		await browser.evaluate(`void (${AREA}.scrollTop = 100)`);
		await browser.evaluate(PAINTED);
		await browser.click(`${MENU} [data-calendar-section="toPlan"] [data-calendar-item] button`);
		await browser.click("[data-calendar-back]");
		await browser.wait(has("[data-calendar-axis]"));
		assert.equal(await browser.evaluate(`${AREA}.scrollTop`), 100);
		world.clean();
	});

	it("G2 keeps the current time in the middle at any hour while the room around the grid changes", async () => {
		const { browser } = world;
		const width = async (inlineSize: string) => {
			await browser.evaluate(
				`void (document.querySelector('${PANE}').style.cssText = "inline-size: ${inlineSize}")`,
			);
			await browser.evaluate(PAINTED);
			await browser.evaluate(PAINTED);
		};
		try {
			// Whatever the time is here, it is about noon, about to be midnight and just after it somewhere.
			for (const hour of [12, 23, 0]) {
				const east = ((hour - new Date().getUTCHours() + 36) % 24) - 12;
				const timezoneId = `Etc/GMT${east > 0 ? "-" : "+"}${Math.abs(east)}`;
				await browser.call("Emulation.setTimezoneOverride", { timezoneId });
				await world.open();
				await inTheMiddle(`${hour} o'clock`);
				// Narrow, the menu takes its part of the height after the calendar is there; wide, it gives it back.
				for (const size of ["420px", "100%", "420px"]) {
					await width(size);
					await inTheMiddle(`${hour} o'clock, ${size}`);
				}
			}
		} finally {
			await browser.call("Emulation.setTimezoneOverride", { timezoneId: "" });
		}
		world.clean();
	});

	it("G3 lights every block of the item hovered or focused in the menu, and no other", async () => {
		const { browser } = world;
		const often = itemOf("automation", await world.automation("Feed the cat", { first: ahead(1, 5), every: 360 }));
		const task = itemOf("task", await world.task("Oil the door", { plan: { start: ahead(2, 7), minutes: 30 } }));
		await browser.wait(`${has(`${MENU} ${often}`)} && ${has(`${GRID} ${task}`)}`);
		// 5, 11, 17 and 23 o'clock on six days.
		await waitCount(`${GRID} ${often}`, 24);
		// Whatever ran before: the pointer and the focus are nowhere, and no row moves any more.
		await mouse("mouseMoved", 5, 5);
		await browser.evaluate("document.activeElement?.blur()");
		await world.still();
		await waitCount(LIT, 0);
		await world.hover(`${MENU} ${often}`);
		await litAlone(often, 24);
		await world.hover(`${MENU} ${task}`);
		await litAlone(task, 1);
		await mouse("mouseMoved", 5, 5);
		await waitCount(LIT, 0);
		for (const [item, blocks] of [
			[often, 24],
			[task, 1],
		] as const) {
			await browser.evaluate(`document.querySelector('${MENU} ${item} button').focus()`);
			await litAlone(item, blocks);
		}
		await browser.evaluate("document.activeElement.blur()");
		await waitCount(LIT, 0);
		world.clean();
	});

	it("G4 lights the row and the other blocks of the item hovered on the calendar", async () => {
		const { browser } = world;
		const often = itemOf("automation", await world.automation("Wind the clock", { first: ahead(1, 3), every: 720 }));
		await waitCount(`${GRID} ${often}`, 12);
		const fill = await style(`${GRID} ${often}`, "background-color");
		await world.hover(`${onDay(ahead(3, 0))} ${often}`);
		await litAlone(often, 12);
		await browser.wait(
			`getComputedStyle(document.querySelector('${GRID} ${often}')).backgroundColor !== ${JSON.stringify(fill[0])}`,
		);
		await mouse("mouseMoved", 5, 5);
		await waitCount(LIT, 0);
		// The keyboard's focus on a block does the same; the focus a press leaves does not stay lit.
		await browser.evaluate(`document.querySelector('${GRID} ${often} button').focus()`);
		await litAlone(often, 12);
		await browser.evaluate("document.activeElement.blur()");
		await browser.click(`${onDay(ahead(3, 0))} ${often}`);
		await mouse("mouseMoved", 5, 5);
		await waitCount(LIT, 0);
		world.clean();
	});

	it("G5 goes on when what is hovered is on no day shown, out of sight or deleted", async () => {
		const { browser } = world;
		const far = itemOf("task", await world.task("Far away", { plan: { start: ahead(40, 9), minutes: 30 } }));
		await browser.wait(has(`${MENU} ${far}`));
		await world.hover(`${MENU} ${far}`);
		await litAlone(far, 0);

		const early = itemOf("task", await world.task("Early bird", { plan: { start: ahead(2, 0), minutes: 30 } }));
		await browser.wait(has(`${GRID} ${early}`));
		await browser.evaluate(`void (${AREA}.scrollTop = 1e6)`);
		const top = await browser.evaluate<number>(`${AREA}.scrollTop`);
		assert.ok(top > 100);
		await world.hover(`${MENU} ${early}`);
		await litAlone(early, 1);
		assert.equal(await browser.evaluate(`${AREA}.scrollTop`), top);

		for (const side of [MENU, GRID]) {
			const gone = await world.task("Soon gone", { plan: { start: ahead(4, 13), minutes: 60 } });
			await browser.wait(`${has(`${GRID} ${itemOf("task", gone)}`)} && ${has(`${MENU} ${itemOf("task", gone)}`)}`);
			await world.hover(`${side} ${itemOf("task", gone)}`);
			await litAlone(itemOf("task", gone), 1);
			await world.onBoard((board, ctx) => board.remove({ task: gone }, ctx));
			await waitCount(itemOf("task", gone), 0);
			// What came under the pointer instead may be lit, nothing else.
			await browser.wait(
				`[...document.querySelectorAll("${LIT}")].every((e) => e.dataset.calendarItem === ` +
					`document.querySelector("[data-calendar-item]:hover")?.dataset.calendarItem)`,
			);
		}
		world.clean();
	});

	it("G6 marks later runs, and has one entry a day for an automation that runs very often", async () => {
		const { browser } = world;
		const six = itemOf("automation", await world.automation("Every six", { first: ahead(1, 2), every: 360 }));
		await waitCount(`${GRID} ${six}`, 24);
		assert.equal(await count(`${GRID} ${six}[data-calendar-computed]`), 23);
		assert.equal(await count(`${onDay(ahead(1, 0))} ${six}:not([data-calendar-computed])`), 1);
		assert.deepEqual(await style(`${GRID} ${six}[data-calendar-computed]`, "opacity"), ["0.6"]);
		assert.deepEqual(await style(`${GRID} ${six}:not([data-calendar-computed])`, "opacity"), ["1"]);
		assert.equal(await count("[data-calendar-frequent]"), 0);

		const often = itemOf("automation", await world.automation("Look for mail", { first: ahead(1, 10), every: 15 }));
		await waitCount(`${often}[data-calendar-frequent]`, 6);
		assert.equal(await count(`${GRID} ${often}`), 7);
		const next = `${onDay(ahead(1, 0))} ${often}`;
		assert.equal(await count(next), 1);
		// The strip lies over the hours; it moves them down together, and nothing across.
		const [column, block, axis] = [
			await browser.box(onDay(ahead(1, 0))),
			await browser.box(next),
			await browser.box("[data-calendar-axis]"),
		];
		assert.ok(Math.abs(block.y - column.y - 601) <= 1 && column.y === axis.y, `${block.y} ${column.y} ${axis.y}`);
		const line = await browser.box(NOW);
		assert.ok(Math.abs(line.y + line.height / 2 - axis.y - wallMinutes(Date.now())) <= 2);
		await browser.evaluate(`void (${AREA}.scrollTop = 0)`);
		const chip = await browser.box("[data-calendar-frequent]");
		const midnight = await browser.box("[data-calendar-axis] span");
		assert.ok(midnight.y >= chip.y + chip.height, "00:00 is under the strip");
		assert.equal(chip.x, (await browser.box(onDay(ahead(1, 0)))).x + 5);
		await world.shotOfPane("grid-often-light");
		// It is lit and selected as any other.
		await browser.click(`${often}[data-calendar-frequent]`);
		await waitCount(`${GRID} ${often}${SELECTED}`, 7);
		await litAlone(often, 7);
		world.clean();
	});

	it("G9 moves a task to Done and back by its checkbox, its block staying quiet", async () => {
		const { browser } = world;
		const id = await world.task("Sweep the yard", { column: "review", plan: { start: ahead(5, 9), minutes: 60 } });
		const task = `${GRID} ${itemOf("task", id)}`;
		const check = `${task} [data-calendar-check]`;
		const planned = `${MENU} [data-calendar-section="planned"] ${itemOf("task", id)}`;
		await browser.wait(`${has(task)} && ${has(planned)}`);
		await browser.click(check);
		await inColumn(id, "done");
		await browser.wait(`${has(`${task}[data-calendar-done]`)} && !${has(planned)}`);
		assert.equal(await browser.evaluate(`document.querySelector('${check}').getAttribute("aria-checked")`), "true");
		assert.deepEqual(await style(`${task} button:not([role]) span span`, "text-decoration-line", "opacity"), [
			"line-through",
			"0.7",
		]);
		await untouched();
		await browser.click(check);
		await inColumn(id, "review");
		await browser.wait(`${has(`${task}:not([data-calendar-done])`)} && ${has(planned)}`);

		// Moved by someone else since: it goes back to where it was last.
		await browser.click(check);
		await inColumn(id, "done");
		await world.onBoard((board, ctx) => board.move({ task: id, column: "in-progress" }, ctx));
		await browser.wait(has(`${task}:not([data-calendar-done])`));
		await browser.click(check);
		await inColumn(id, "done");
		await browser.wait(has(`${task}[data-calendar-done]`));
		// By the keyboard, and twice at once.
		await browser.evaluate(`document.querySelector('${check}').focus()`);
		await key(" ", 32, " ");
		await inColumn(id, "in-progress");
		await doublePress(check);
		await browser.wait(has(`${task}:not([data-calendar-done])`));
		await inColumn(id, "in-progress");
		await untouched();
		assert.equal(await count("[data-calendar-error]"), 0);

		// Done before this page saw it anywhere else.
		const done = await world.task("Long done", { column: "done", plan: { start: ahead(5, 12), minutes: 30 } });
		await browser.wait(has(`${GRID} ${itemOf("task", done)}[data-calendar-done]`));
		await browser.click(`${GRID} ${itemOf("task", done)} [data-calendar-check]`);
		await inColumn(done, "backlog");
		world.clean();
	});

	it("G10 selects by a press, lets go by one elsewhere and Escape, opens by two and Enter, takes off by Delete", async () => {
		const { browser } = world;
		const id = await world.task("Fix the lamp", { plan: { start: ahead(6, 9), minutes: 60 } });
		const other = await world.task("Read a book", { plan: { start: ahead(6, 11), minutes: 60 } });
		const task = `${GRID} ${itemOf("task", id)}`;
		await browser.wait(`${has(task)} && ${has(`${GRID} ${itemOf("task", other)}`)}`);
		const looks = () => style(task, "box-shadow", "background-color", "z-index");
		const [shadow, fill] = await looks();
		assert.equal(shadow, "none");

		await browser.click(task);
		await browser.wait(has(`${task}${SELECTED}`));
		await waitCount(SELECTED, 2);
		assert.equal(await count(`${MENU} ${itemOf("task", id)}${SELECTED}`), 1);
		// His ring: 1 px of the canvas, then 2 of the text's colour.
		assert.match((await looks())[0] ?? "", /0px 0px 0px 1px, .* 0px 0px 0px 3px$/);
		await browser.wait(
			`getComputedStyle(document.querySelector('${task}')).backgroundColor !== ${JSON.stringify(fill)}`,
		);
		await mouse("mouseMoved", 5, 5);
		await browser.wait(
			`getComputedStyle(document.querySelector('${MENU} ${SELECTED}')).backgroundColor !== "rgba(0, 0, 0, 0)"`,
		);
		await browser.click(`${GRID} ${itemOf("task", other)}`);
		await browser.wait(`!${has(`${task}${SELECTED}`)}`);
		await waitCount(SELECTED, 2);
		await pressNothing();
		await waitCount(SELECTED, 0);
		await browser.click(task);
		await waitCount(SELECTED, 2);
		await browser.escape();
		await waitCount(SELECTED, 0);
		await untouched();

		const title = (words: string) =>
			`document.querySelector('${PANE} [data-tasks-title]')?.value === ${JSON.stringify(words)}`;
		await doublePress(task);
		await browser.wait(title("Fix the lamp"));
		await browser.click("[data-calendar-back]");
		await browser.wait(has(task));
		await browser.click(task);
		await waitCount(SELECTED, 2);
		await browser.enter();
		await browser.wait(title("Fix the lamp"));
		await browser.click("[data-calendar-back]");
		await browser.wait(has(task));

		// An automation has nothing to take off; a task goes to To plan, and is not deleted.
		const run = itemOf("automation", await world.automation("Ring the bell", { first: ahead(6, 14), every: 0 }));
		await browser.wait(has(`${GRID} ${run}`));
		await browser.click(`${GRID} ${run}`);
		await browser.wait(has(`${GRID} ${run}${SELECTED}`));
		await key("Delete", 46);
		assert.equal(await count(`${GRID} ${run}${SELECTED}`), 1);
		await browser.enter();
		await browser.wait(has("[data-automation-settings]"));
		await browser.click("[data-calendar-back]");
		for (const [name, code, victim] of [
			["Delete", 46, id],
			["Backspace", 8, other],
		] as const) {
			const block = `${GRID} ${itemOf("task", victim)}`;
			await browser.wait(has(block));
			await browser.click(block);
			await browser.wait(has(`${block}${SELECTED}`));
			await key(name, code);
			await waitCount(block, 0);
			await browser.wait(has(`${MENU} [data-calendar-section="toPlan"] ${itemOf("task", victim)}`));
		}
		// The keys go on working where the block was.
		await key("w", 87, "w");
		await browser.wait(`document.querySelector('${GRID}').dataset.calendarView === "week"`);
		const cards = async () => (await world.onBoard((board, ctx) => board.list({}, ctx))).filter(({ plan }) => plan);
		while ((await cards()).some((card) => card.id === id || card.id === other)) await browser.evaluate("1");
		assert.equal(await columnOf(id), "backlog");
		world.clean();
	});

	it("G11 has the measures of the owner's Calendar app, and titles that read in light and dark", async () => {
		const { browser } = world;
		const day = onDay(ahead(6, 0));
		const plan = (hours: number, minutes: number) => ({ plan: { start: ahead(6, hours), minutes } });
		const one = `${day} ${itemOf("task", await world.task("Left", plan(18, 60)))}`;
		const two = `${day} ${itemOf("task", await world.task("Right", plan(18.5, 60)))}`;
		const run = `${day} ${itemOf("automation", await world.automation("Look up", { first: ahead(6, 20), every: 0 }))}`;
		await browser.wait([one, two, run].map(has).join(" && "));
		const [axis, column, left, right] = (await Promise.all(
			["[data-calendar-axis]", day, one, two].map((selector) => browser.box(selector)),
		)) as [Box, Box, Box, Box];
		assert.equal(axis.width, 64);
		const labels = await browser.evaluate<[string, number][]>(
			'[...document.querySelectorAll("[data-calendar-axis] span")].map((s) => { const r = s.getBoundingClientRect(); return [s.textContent, r.top]; })',
		);
		assert.equal(labels.length, 25);
		assert.deepEqual([labels[0]?.[0], labels[9]?.[0], labels[24]?.[0]], ["00:00", "09:00", "24:00"]);
		assert.equal((labels[10]?.[1] ?? 0) - (labels[9]?.[1] ?? 0), 60);
		assert.equal((labels[9]?.[1] ?? 0) - axis.y, 530);
		assert.ok(Math.abs(right.x - (left.x + left.width) - 2) < 0.1, `${right.x - left.x - left.width} between them`);
		assert.ok(Math.abs(left.width - right.width) < 0.1);
		// 1 is the column's line.
		assert.ok(Math.abs(left.x - column.x - 3) < 0.1, `${left.x - column.x} at the side`);
		const check = await browser.box(`${one} [data-calendar-check]`);
		assert.deepEqual([check.width, check.height, check.y - left.y, check.x - left.x], [16, 16, 4, 4]);
		assert.deepEqual(await style(run, "border-left-width", "padding", "font-size"), ["3px", "4px 8px", "12px"]);
		assert.deepEqual(await style(one, "border-radius", "font-size"), ["2px", "12px"]);

		const readable = async (scheme: string) => {
			for (const block of [one, run]) {
				const words = `${block} button:not([role]) span span`;
				const ratio = await contrast(words);
				assert.ok(ratio >= 4.5, `${block} in ${scheme}: ${ratio}`);
			}
			for (const [block, name] of [
				[one, "a task"],
				[run, "an automation"],
			] as const) {
				await world.hover(block);
				await browser.wait(
					`document.querySelector('${block}').getAnimations().length === 0 && ${has(`${block}${LIT}`)}`,
				);
				const ratio = await contrast(`${block} button:not([role]) span span`);
				assert.ok(ratio >= 4.5, `${name} hovered in ${scheme}: ${ratio}`);
			}
			await mouse("mouseMoved", 5, 5);
			await waitCount(LIT, 0);
		};
		await readable("light");
		const ink = (await style(one, "color"))[0];
		// The theme changes while it is open.
		await browser.colorScheme("dark");
		await browser.wait(`getComputedStyle(document.querySelector('${one}')).color !== ${JSON.stringify(ink)}`);
		await browser.wait(`document.querySelector('${one}').getAnimations().length === 0`);
		await readable("dark");
		await browser.colorScheme("light");
		await browser.wait(`getComputedStyle(document.querySelector('${one}')).color === ${JSON.stringify(ink)}`);
		world.clean();
	});

	it("G8 has the times of the page's zone", async () => {
		const { browser } = world;
		// 23:30 in London is half past eight the next day in Tokyo.
		const start = Date.UTC(2028, 5, 14, 23, 30);
		const id = await world.task("Call Tokyo", { plan: { start, minutes: 60 } });
		try {
			await browser.call("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
			await world.open();
			await browser.click('[data-calendar-heading="2028-06-15"]');
			const block = `[data-calendar-day="2028-06-15"] ${itemOf("task", id)}`;
			await browser.wait(has(block));
			const [column, box] = [await browser.box('[data-calendar-day="2028-06-15"]'), await browser.box(block)];
			assert.ok(Math.abs(box.y - column.y - boxOf({ from: 510, to: 570 }).top) <= 1, `${box.y - column.y}`);
			assert.ok(await browser.evaluate(says(block, "08:30 AM")));
		} finally {
			await browser.call("Emulation.setTimezoneOverride", { timezoneId: "" });
		}
		world.clean();
	});

	it("has a world that keeps the chat's worker without a page, and hovers what appears late", async () => {
		const { browser } = world;
		const workers = () =>
			execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 1e8 })
				.split("\n")
				.map((line) => line.trim().split(/\s+/))
				.filter(([, parent, ...command]) => parent === `${process.pid}` && /worker\.[jt]s/.test(command.join(" ")))
				.map(([pid]) => pid);
		const before = workers();
		assert.equal(before.length, 1);
		await browser.open("about:blank");
		// Longer than the test server's own 300 ms and the worker's end after it.
		await new Promise((done) => setTimeout(done, 3000));
		assert.deepEqual(workers(), before);
		await world.open();
		assert.deepEqual(workers(), before);

		await browser.evaluate(
			"void setTimeout(() => { const late = document.body.appendChild(document.createElement('i')); late.id = 'late'; " +
				"late.style.cssText = 'position: fixed; inset: 0 auto auto 0; inline-size: 9px; block-size: 9px; z-index: 9999'; }, 300)",
		);
		await world.hover("#late");
		await browser.wait(`document.querySelector("#late").matches(":hover")`);
		world.clean();
	});

	// Last: after a phone's touch the page has no mouse to hover with.
	it("G7 has calendar and menu in view in a narrow pane, on a phone and in a wide pane, nothing wider than it", async () => {
		const { browser } = world;
		const fits = async (name: string) => {
			const [pane, grid, menu] = [await browser.box(PANE), await browser.box(GRID), await browser.box(MENU)];
			const area = await browser.evaluate<number>(`${AREA}.clientHeight`);
			assert.ok(area > 100, `${name}: ${area} of the hours are in view`);
			assert.ok(menu.height > 100 && menu.y + menu.height <= pane.y + pane.height + 1, `${name}: the menu is`);
			if (name === "wide") assert.ok(menu.x === pane.x && grid.x >= menu.x + menu.width, name);
			else assert.ok(grid.y + grid.height <= menu.y + 1, `${name}: the calendar above the menu`);
			const wider = await browser.evaluate<string[]>(
				`(() => { const pane = document.querySelector('${PANE}'); const { left, right } = pane.getBoundingClientRect(); ` +
					`return [pane, ...pane.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); ` +
					"return r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5); }).map((e) => e.outerHTML.slice(0, 80)); })()",
			);
			assert.deepEqual(wider, [], name);
			assert.equal(await browser.evaluate(`${AREA}.scrollWidth - ${AREA}.clientWidth`), 0, name);
		};
		await fits("wide");
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = "inline-size: 420px"`);
		await browser.wait(`document.querySelector('${MENU}').getBoundingClientRect().width === 420`);
		for (const days of ["d", "3", "9"]) {
			await look(days);
			await waitCount("[data-calendar-day]", days === "d" ? 1 : Number(days));
			await fits(`420 px, ${days}`);
		}
		await browser.size(PHONE);
		await world.open();
		await look("d");
		await browser.click(`[data-calendar-heading="${dayKey(addDays(new Date(), 2))}"]`);
		await browser.evaluate(`void (${AREA}.scrollTop = 560)`);
		await fits("a phone");
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		await world.shotOfPane("grid-phone-day-light");
		// A finger can't hover: its tap opens.
		const block = `${GRID} [data-calendar-item^="task:"]`;
		await browser.evaluate(`document.querySelector('${block}').scrollIntoView({ block: "center" })`);
		const tap = async (x: number, y: number) => {
			await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
			// As long as a finger rests: the focus comes when it is lifted.
			await browser.evaluate("new Promise((done) => setTimeout(done, 100))");
			await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		// The focus a tap leaves on the checkbox lights nothing.
		const check = await browser.box(`${block} [data-calendar-check]`);
		await tap(check.x + check.width / 2, check.y + check.height / 2);
		await browser.wait(`document.activeElement?.matches("[data-calendar-check]") === true`);
		await browser.evaluate(PAINTED);
		assert.equal(await count(LIT), 0);
		const { x, y, width } = await browser.box(block);
		await tap(x + width - 10, y + 20);
		await browser.wait(has(`${PANE} [data-tasks-title]`));
		world.clean();
	});
});
