// The month in a real page: six weeks of days with up to three entries each, hover on either side, and the way to a day.
// How to run it: world.ts.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { addDays, addMonths, dayKey, isWeekend, monthGrid } from "../dates.ts";
import { titleOf } from "../views.ts";
import { ahead, has, itemOf, MENU, openWorld, PANE, SKIP, type World } from "./world.ts";

const GRID = `${PANE} [data-calendar-grid]`;
/** A window whose pane has the menu at the left. */
const WIDE = { width: 2800, height: 900, phone: false } as const;
const DAY = `${GRID} [data-calendar-day]`;
const LIT = "[data-lit]";
/** "+N more", in a day: what is last there and is no entry. */
const MORE = ":last-child:not(:first-child, [data-calendar-item])";

describe("the month", { skip: SKIP }, () => {
	let world: World;

	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: WIDE });
		await world.stage();
	});
	/** This month, the pointer nowhere. */
	beforeEach(async () => {
		await leave();
		await world.open();
		await focusPane();
		await key("m");
		await waitCount(DAY, 42);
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
	const days = () =>
		world.browser.evaluate<string[]>(
			`[...document.querySelectorAll('${DAY}')].map((day) => day.dataset.calendarDay)`,
		);
	const viewIs = (view: string) =>
		world.browser.wait(`document.querySelector('${GRID}').dataset.calendarView === "${view}"`);
	const onDay = (at: number | Date) => `${GRID} [data-calendar-day="${dayKey(new Date(at))}"]`;
	const leave = () => world.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
	const focusPane = () => world.browser.evaluate(`document.querySelector('${GRID}').parentElement.focus()`);
	const key = async (name: string, modifiers = 0) => {
		const event = { key: name, windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0), modifiers };
		const text = modifiers === 0 ? { text: name } : {};
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	/** Tab, or with Shift (8) back. */
	const tab = async (modifiers: number) => {
		const event = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers };
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
		await world.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	/** The words of a day's entries, and of "+N more". */
	const wordsOf = (day: string) =>
		world.browser.evaluate<string[]>(
			`[...document.querySelectorAll('${day} [data-calendar-item], ${day} > ${MORE}')].map((e) => e.textContent)`,
		);
	const plan = (at: number, minutes = 30) => ({ plan: { start: at, minutes } });
	/** Removes what a case planned, so that the next finds the days as they were. */
	const remove = async (...tasks: Awaited<ReturnType<World["task"]>>[]) => {
		for (const task of tasks) await world.onBoard((board, ctx) => board.remove({ task }, ctx));
	};
	/** Five tasks on the day of `at`, from the first hour on. */
	const five = async (at: number) => {
		const tasks = [];
		for (const [index, title] of ["First", "Second", "Third", "Fourth", "Fifth"].entries())
			tasks.push(await world.task(title, plan(at + index * 3_600_000)));
		return tasks;
	};

	// First, while there is nothing but the items of the pictures.
	it("M1 looks as the picture of the owner's Calendar app", async () => {
		const { browser } = world;
		await browser.click(`[data-calendar-heading="${dayKey(addDays(new Date(), 2))}"]`);
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			await browser.wait(`matchMedia("(prefers-color-scheme: ${scheme})").matches`);
			await leave();
			await waitCount(LIT, 0);
			await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
			await world.shotOfPane(`month-${scheme}`);
			// "Two" is hidden: its day says so.
			const two = `${MENU} [data-calendar-heading="${dayKey(addDays(new Date(), 3))}"]`;
			await browser.wait(has(two));
			await browser.evaluate(
				`[...document.querySelectorAll('${MENU} [data-calendar-item]')].find((row) => row.textContent.includes("Two")).setAttribute("data-test-two", "")`,
			);
			await world.hover("[data-test-two]");
			await waitCount(`${DAY} > ${MORE}${LIT}`, 1);
			await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
			await world.shotOfPane(`month-hover-${scheme}`);
		}
		await browser.colorScheme("light");
		world.clean();
	});

	it("M1 has six weeks with a task and an automation on their days, reached by the view menu, and goes by months", async () => {
		const { browser } = world;
		const today = new Date();
		const task = await world.task("Paint the fence", plan(ahead(4, 9)));
		const done = await world.task("Oil the door", { column: "done", ...plan(ahead(4, 10)) });
		const automation = await world.automation("Water the plants", { first: ahead(4, 7), every: 0 });
		const often = await world.automation("Feed the cat", { first: ahead(5, 5), every: 360 });
		await key("d");
		await viewIs("day");
		await browser.click("[data-calendar-switcher]");
		await browser.click('[data-calendar-switch="month"]');
		await viewIs("month");
		assert.deepEqual(await days(), monthGrid(today).map(dayKey));
		assert.equal(monthGrid(today)[0]?.getDay(), 1);
		assert.equal(await browser.text("[data-calendar-title]"), titleOf("month", today, "en-US"));

		// Tasks first, though the automation runs before them; each once, and one that runs four times a day too.
		await browser.wait(
			[task, done].map((id) => has(`${onDay(ahead(4, 0))} ${itemOf("task", id)}`)).join(" && ") +
				` && ${has(`${onDay(ahead(4, 0))} ${itemOf("automation", automation)}`)}`,
		);
		assert.deepEqual(await wordsOf(onDay(ahead(4, 0))), ["Paint the fence", "Oil the door", "Water the plants"]);
		assert.equal(await count(`${GRID} ${itemOf("task", task)}`), 1);
		await browser.wait(has(`${onDay(ahead(5, 0))} ${itemOf("automation", often)}`));
		assert.equal(await count(`${onDay(ahead(5, 0))} ${itemOf("automation", often)}`), 1);
		const crossed = `${GRID} ${itemOf("task", done)}[data-calendar-done]`;
		assert.deepEqual(await style(crossed, "text-decoration-line", "opacity"), ["line-through", "0.7"]);
		const tinted = `${GRID} ${itemOf("automation", automation)}`;
		assert.deepEqual(await style(tinted, "border-left-width", "font-size", "height"), ["3px", "12px", "16px"]);

		// Six even rows under the weekdays, today alone in a circle, the other months' days muted.
		const boxes = await browser.evaluate<[number, number][]>(
			`[...document.querySelectorAll('${DAY}')].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; })`,
		);
		for (const [width, height] of boxes) {
			assert.ok(Math.abs(width - (boxes[0]?.[0] ?? 0)) < 0.1, `${width} wide`);
			assert.ok(Math.abs(height - (boxes[0]?.[1] ?? 0)) < 0.1, `${height} high`);
		}
		const circle = `${onDay(today)}[aria-current="date"] > :first-child`;
		assert.equal(await count(`${DAY}[aria-current]`), 1);
		assert.equal(await browser.text(circle), String(today.getDate()));
		assert.deepEqual(await style(circle, "width", "height", "border-radius", "corner-shape"), [
			"24px",
			"24px",
			"50%",
			// What "round" computes to.
			"superellipse(1)",
		]);
		const colour = async (day: Date) => (await style(`${onDay(day)} > :first-child`, "color"))[0];
		const inside = monthGrid(today).filter((day) => dayKey(day) !== dayKey(today));
		const [own, other] = [true, false].map((mine) =>
			inside.find((day) => (day.getMonth() === today.getMonth()) === mine),
		);
		assert.ok(own && other);
		assert.notEqual(await colour(own), await colour(other));

		for (const [name, by] of [
			["next", 1],
			["next", 2],
			["today", 0],
			["previous", -1],
		] as const) {
			await browser.click(`[data-calendar-${name}]`);
			const date = by === 2 ? addMonths(addMonths(today, 1), 1) : addMonths(today, by);
			await browser.wait(
				`document.querySelector("[data-calendar-title]").textContent === ${JSON.stringify(titleOf("month", date, "en-US"))}`,
			);
			assert.deepEqual(await days(), monthGrid(date).map(dayKey), `${name} ${by}`);
		}
		await remove(task, done);
		world.clean();
	});

	it("M2 shows three of five tasks and +2 more, opens the day by a press, and has five columns without weekends", async () => {
		const { browser } = world;
		// A month that is over has no runs of automations.
		const monday = monthGrid(addMonths(new Date(), -1))[14] ?? new Date();
		const [tuesday, wednesday] = [addDays(monday, 1), addDays(monday, 2)];
		const tasks = await five(tuesday.getTime() + 9 * 3_600_000);
		const bell = await world.task("Ring the bell", plan(wednesday.getTime() + 9 * 3_600_000));
		await browser.click("[data-calendar-previous]");
		await browser.wait(has(`${onDay(tuesday)} > ${MORE}`));
		assert.deepEqual(await wordsOf(onDay(tuesday)), ["First", "Second", "Third", "+2 more"]);
		assert.equal(await count(`${onDay(wednesday)} > ${MORE}`), 0);

		// Anywhere on it: on its room, on an entry and on what says there is more.
		for (const [day, at] of [
			[wednesday, ""],
			[wednesday, itemOf("task", bell)],
			[tuesday, `> ${MORE}`],
		] as const) {
			await browser.click(`${onDay(day)} ${at}`.trim());
			await viewIs("day");
			await browser.wait(has(`[data-calendar-head="${dayKey(day)}"]`));
			assert.equal(await count("[data-calendar-day]"), 1);
			assert.equal(await count("[data-calendar-selected]"), 0);
			assert.doesNotMatch(await browser.evaluate<string>("location.pathname"), /\/(task|automation)\//);
			// The keys go on working where the cell was.
			await key("m");
			await viewIs("month");
		}
		// By the keyboard too.
		await browser.evaluate(`document.querySelector('${onDay(tuesday)}').focus()`);
		await browser.enter();
		await viewIs("day");
		await browser.wait(has(`[data-calendar-head="${dayKey(tuesday)}"]`));
		assert.equal(await count(`${GRID} [data-calendar-item]`), 5);
		await key("m");
		await waitCount(DAY, 42);

		// Shift with Ctrl.
		await key("e", 8 + 2);
		await waitCount(DAY, 30);
		assert.deepEqual(
			await days(),
			monthGrid(tuesday)
				.filter((day) => !isWeekend(day))
				.map(dayKey),
		);
		const columns = await browser.evaluate<number>(
			`new Set([...document.querySelectorAll('${DAY}')].map((e) => e.getBoundingClientRect().left)).size`,
		);
		assert.equal(columns, 5);
		await world.shotOfPane("month-no-weekends-light");
		await key("e", 8 + 2);
		await waitCount(DAY, 42);
		await remove(...tasks, bell);
		world.clean();
	});

	it("M2 goes on with the keys after what had the focus went away with the days", async () => {
		const { browser } = world;
		const tomorrow = new Date(ahead(1, 0));
		const task = await world.task("Shut the gate", plan(ahead(1, 11)));
		await key("7");
		await waitCount("[data-calendar-day]", 7);
		const block = `${onDay(tomorrow)} ${itemOf("task", task)}`;
		await browser.wait(has(block));
		await browser.evaluate(`document.querySelector('${block} button').focus()`);
		// Today alone, then the days of the month: neither has the block.
		await key("d");
		await viewIs("day");
		await key("m");
		await viewIs("month");
		// What stays keeps it.
		await browser.evaluate("document.querySelector('[data-calendar-today]').focus()");
		await key("d");
		await viewIs("day");
		assert.equal(await browser.evaluate("document.activeElement.matches('[data-calendar-today]')"), true);
		await remove(task);
		world.clean();
	});

	it("M3 lights the entries of what is hovered in the menu, its row for an entry, and +N more for what it hides", async () => {
		const { browser } = world;
		const weekly = itemOf(
			"automation",
			await world.automation("Wind the clock", { first: ahead(1, 3), every: 1440 }),
		);
		const tasks = await five(ahead(5, 9));
		const [first, , , , last] = tasks.map((id) => itemOf("task", id));
		assert.ok(first && last);
		const more = `${onDay(ahead(5, 0))} > ${MORE}`;
		await browser.wait(`${has(`${GRID} ${first}`)} && ${has(more)} && ${has(`${MENU} ${last}`)}`);
		await waitCount(LIT, 0);
		const rest = await style(`${GRID} ${first}`, "background-color");

		await world.hover(`${MENU} ${first}`);
		await browser.wait(`${has(`${GRID} ${first}${LIT}`)} && ${has(`${MENU} ${first}${LIT}`)}`);
		await waitCount(LIT, 2);
		await browser.wait(
			`getComputedStyle(document.querySelector('${GRID} ${first}')).backgroundColor !== ${JSON.stringify(rest[0])}`,
		);
		// The fifth is not on the calendar: what hides it says so, on that day alone.
		await world.hover(`${MENU} ${last}`);
		await browser.wait(`${has(`${more}${LIT}`)} && ${has(`${MENU} ${last}${LIT}`)}`);
		await waitCount(LIT, 2);
		await leave();
		await waitCount(LIT, 0);

		// From the calendar: the row and the item's other entries.
		await world.hover(`${GRID} ${first}`);
		await browser.wait(has(`${MENU} ${first}${LIT}`));
		await waitCount(LIT, 2);
		const runs = await count(`${GRID} ${weekly}`);
		assert.ok(runs > 1, `${runs} entries`);
		const day = `${onDay(ahead(1, 0))} ${weekly}`;
		assert.equal(await count(day), 1);
		await world.hover(day);
		await browser.wait(has(`${MENU} ${weekly}${LIT}`));
		await waitCount(`${GRID} ${weekly}${LIT}`, runs);
		// Of a day that hides its run, "+N more" is.
		await browser.wait(has(`${more}${LIT}`));
		// The room of a cell is no item.
		await world.hover(`${onDay(ahead(5, 0))} > :first-child`);
		await waitCount(LIT, 0);
		// The keyboard's focus in the menu does the same.
		await browser.evaluate(`document.querySelector('${MENU} ${last} button').focus()`);
		await browser.wait(has(`${more}${LIT}`));
		await browser.evaluate("document.activeElement.blur()");
		await remove(...tasks);
		world.clean();
	});

	it("M4 fits a pane of 420 px: six weeks, nothing wider than it and nothing cut off", async () => {
		const { browser } = world;
		const tasks = await five(ahead(5, 9));
		const more = `${onDay(ahead(5, 0))} > ${MORE}`;
		await browser.wait(has(more));
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = "inline-size: 420px"`);
		await browser.wait(`document.querySelector('${MENU}').getBoundingClientRect().width === 420`);
		assert.equal(await count(DAY), 42);
		const wrong = await browser.evaluate<string[]>(
			`(() => { const pane = document.querySelector('${PANE}'); const { left, right } = pane.getBoundingClientRect(); ` +
				`const wider = [pane, ...pane.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5); }); ` +
				`const cut = [...document.querySelectorAll('${DAY}')].filter((e) => e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth); ` +
				`const narrow = [...document.querySelectorAll('${DAY} > ${MORE}')].filter((e) => { const words = document.createRange(); words.selectNodeContents(e); return words.getBoundingClientRect().right > e.getBoundingClientRect().right; }); ` +
				"return [...wider, ...cut, ...narrow].map((e) => e.outerHTML.slice(0, 120)); })()",
		);
		assert.deepEqual(wrong, []);
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		await world.shotOfPane("month-narrow-light");
		const [grid, menu] = [await browser.box(GRID), await browser.box(MENU)];
		// All six weeks can be reached, and the weekdays stay over them.
		await browser.evaluate(`document.querySelectorAll('${DAY}')[41].scrollIntoView({ block: "nearest" })`);
		const last = await browser.box(`${DAY}:last-child`);
		assert.ok(last.y >= grid.y && last.y + last.height <= menu.y + 1, `${last.y} to ${last.y + last.height}`);
		await world.hover(more);
		await browser.click(more);
		await viewIs("day");
		await remove(...tasks);
		world.clean();
	});

	it("M4 keeps the weekdays whole, and a focused day in view under them, where the weeks need more height than 420 px give", async () => {
		const { browser } = world;
		const weeks = monthGrid(new Date());
		const tasks = [];
		for (const week of [1, 2, 3, 4])
			for (const half of [0, 1, 2, 3])
				tasks.push(
					await world.task(
						`Week ${week}, ${half}`,
						plan((weeks[week * 7 + 1]?.getTime() ?? 0) + (20 + half) * 1_800_000),
					),
				);
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = "inline-size: 420px"`);
		await browser.wait(`document.querySelector('${MENU}').getBoundingClientRect().width === 420`);
		for (const week of [1, 2, 3, 4]) await browser.wait(has(`${onDay(weeks[week * 7 + 1] ?? 0)} > ${MORE}`));
		const month = `document.querySelector('${DAY}').parentElement`;
		/** Of each weekday: its height, how far it is under the month's top, and whether its words are within it. */
		const heads = () =>
			browser.evaluate<[number, number, boolean][]>(
				`[...${month}.children].slice(0, 7).map((e) => { const words = document.createRange(); words.selectNodeContents(e); const [w, r] = [words.getBoundingClientRect(), e.getBoundingClientRect()]; return [Math.round(r.height), Math.round(r.top - ${month}.getBoundingClientRect().top), w.height > 0 && w.top >= r.top && w.bottom <= r.bottom]; })`,
			);
		const whole = Array.from({ length: 7 }, () => [33, 0, true]);
		assert.ok(await browser.evaluate(`${month}.scrollHeight > ${month}.clientHeight`), "the weeks scroll");
		assert.deepEqual(await heads(), whole);
		await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
		await world.shotOfPane("month-narrow-full-light");
		await browser.evaluate(`${month}.scrollTop = ${month}.scrollHeight`);
		await browser.wait(`${month}.scrollTop > 0`);
		assert.deepEqual(await heads(), whole);

		// Through all days by Tab and back: each stops between the weekdays and the month's end, but for a pixel's part.
		await browser.evaluate(`document.querySelector('${DAY}').focus()`);
		const covered: string[] = [];
		for (const modifiers of [0, 8])
			for (let step = 1; step < 42; step++) {
				await tab(modifiers);
				covered.push(
					...(await browser.evaluate<string[]>(
						`(() => { const day = document.activeElement; const [r, head, room] = [day, ${month}.firstElementChild, ${month}].map((e) => e.getBoundingClientRect()); return day.matches('${DAY}') && r.top >= head.bottom - 1 && r.bottom <= room.bottom + 1 ? [] : [day.dataset.calendarDay + ": " + r.top + " to " + r.bottom]; })()`,
					)),
				);
			}
		assert.deepEqual(covered, []);
		assert.equal(await browser.evaluate("document.activeElement.dataset.calendarDay"), (await days())[0]);
		await remove(...tasks);
		world.clean();
	});
});
