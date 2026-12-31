// The calendar's header in a real page: the title, the view menu, Today and the arrows, the heads of the days, the
// settings kept in the browser and the keys. How to run it: world.ts.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { addDays, addMonths, dayKey, isoWeek } from "../dates.ts";
import { daysOf, titleOf, type View, withoutWeekends } from "../views.ts";
import { has, openWorld, PANE, SKIP, type World } from "./world.ts";

const COMPOSER = '[role="textbox"][aria-label="Message"]';
const GRID = `${PANE} [data-calendar-grid]`;
const TITLE = "[data-calendar-title]";
const SWITCHER = "[data-calendar-switcher]";
/** In the page: forgets what the calendar keeps in this browser, and nothing else. */
const FORGET =
	'for (const key of Object.keys(localStorage)) if (key.includes("local.calendar.view")) localStorage.removeItem(key)';
const ROW = '[data-calendar-switch="day"]';
/** A window whose pane has the menu at the left and the four arrows. */
const WIDE = { width: 2800, height: 900, phone: false } as const;

const keysOf = (view: View, date: Date, count?: number, weekends = true) => {
	const days = daysOf(view, date, count);
	return (weekends ? days : withoutWeekends(view, days)).map(dayKey);
};

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

describe("the calendar's header", { skip: SKIP }, () => {
	let world: World;
	/** The day the page opened at. */
	let today: Date;

	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: WIDE });
		await world.stage();
	});
	beforeEach(async () => {
		// As someone who never chose anything.
		await world.browser.evaluate(FORGET);
		await world.browser.size(WIDE);
		await world.browser.reload();
		await world.browser.wait(has(GRID));
		await world.still();
		today = new Date();
	});
	after(() => world?.close());

	const heads = () =>
		world.browser.evaluate<string[]>(
			'[...document.querySelectorAll("[data-calendar-head]")].map((head) => head.dataset.calendarHead)',
		);
	/** Waits until the calendar shows `view` with these heads and the title of `date`. */
	const shows = async (view: View, days: readonly string[], date: Date) => {
		const { browser } = world;
		await browser.wait(
			`document.querySelector('${GRID}').dataset.calendarView === "${view}" && ` +
				`[...document.querySelectorAll("[data-calendar-head]")].map((head) => head.dataset.calendarHead).join() === "${days.join()}"`,
		);
		assert.equal(await browser.text(TITLE), titleOf(view, date, "en-US"));
	};
	const box = (selector: string) =>
		world.browser.evaluate<Box>(
			`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`,
		);
	const openMenu = async () => {
		await world.browser.click(SWITCHER);
		await world.browser.wait(has(ROW));
	};
	const choose = async (view: View) => {
		await openMenu();
		await world.browser.click(`[data-calendar-switch="${view}"]`);
		await world.browser.wait(`!${has(ROW)}`);
	};
	const openDays = async () => {
		await openMenu();
		await world.hover('[data-calendar-switch="days"]');
		await world.browser.wait(has("[data-calendar-days]"));
	};
	const openSettings = async () => {
		await openMenu();
		// "View settings" is the last row with a submenu.
		await world.browser.evaluate(
			`[...document.querySelector('${ROW}').parentElement.querySelectorAll("[aria-expanded]")].at(-1).setAttribute("data-test-settings", "")`,
		);
		await world.browser.click("[data-test-settings]");
		await world.browser.wait(has("[data-calendar-weekends]"));
	};
	const press = async (key: string, modifiers = 0) => {
		const code = /\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`;
		const windowsVirtualKeyCode = key.toUpperCase().charCodeAt(0);
		const text = modifiers === 0 ? { text: key } : {};
		await world.browser.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key,
			code,
			windowsVirtualKeyCode,
			modifiers,
			...text,
		});
		await world.browser.call("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			code,
			windowsVirtualKeyCode,
			modifiers,
		});
	};
	/** Presses on nothing in the calendar, as a person who looks at it does. */
	const focusPane = async () => {
		const { right, bottom } = await box(GRID);
		for (const type of ["mousePressed", "mouseReleased"])
			await world.browser.call("Input.dispatchMouseEvent", {
				type,
				x: right - 30,
				y: bottom - 30,
				button: "left",
				clickCount: 1,
			});
		await world.browser.wait(`document.querySelector('${PANE}').contains(document.activeElement)`);
	};

	it("H1 has the list's button and the title left, then the view button, Today and the arrows in one row, over the days' heads", async () => {
		const { browser } = world;
		await shows("week", keysOf("week", today), today);
		const grid = await box(GRID);
		const order = [
			TITLE,
			SWITCHER,
			"[data-calendar-today]",
			"[data-calendar-previous-week]",
			"[data-calendar-previous]",
			"[data-calendar-next]",
			"[data-calendar-next-week]",
		];
		const boxes = await Promise.all(order.map(box));
		for (const [index, { left, top, bottom, width, height }] of boxes.entries()) {
			const name = order[index];
			if (index > 0) assert.ok(left >= (boxes[index - 1]?.right ?? 0), `${name} is right of the one before`);
			assert.ok(top >= grid.top + 12 && bottom <= grid.top + 48, `${name} is in the row`);
			if (index > 2) assert.deepEqual([width, height], [32, 32], name);
			if (index > 1) assert.equal(Math.round(left - (boxes[index - 1]?.right ?? 0)), 6, name);
		}
		const list = await box("[data-calendar-list]");
		assert.deepEqual([list.left, list.width, list.height], [grid.left + 16, 32, 32]);
		assert.equal(boxes[0]?.left, list.right + 8);
		assert.equal(boxes.at(-1)?.right, grid.right - 16);
		const style = await browser.evaluate(
			`(() => { const { fontSize, fontWeight } = getComputedStyle(document.querySelector("${TITLE}")); ` +
				`return [fontSize, fontWeight, document.querySelector("${TITLE}").parentElement.clientHeight]; })()`,
		);
		assert.deepEqual(style, ["20px", "700", 52]);
		assert.ok((await browser.text(SWITCHER)).startsWith("Week"));

		const first = await box("[data-calendar-head]");
		assert.equal(first.left, grid.left + 64);
		assert.equal(first.top, grid.top + 52);
		const marked = await browser.evaluate<string[]>(
			`[...document.querySelectorAll('[data-calendar-head][aria-current="date"]')].map((head) => head.dataset.calendarHead)`,
		);
		assert.deepEqual(marked, [dayKey(today)]);
		const mark = `[data-calendar-head="${dayKey(today)}"] span`;
		assert.equal(await browser.text(mark), String(today.getDate()));
		assert.ok((await box(mark)).width >= 36);
		const ink = () => browser.evaluate<string>(`getComputedStyle(document.querySelector('${mark}')).color`);
		assert.match(await ink(), /^rgba\((255, 255, 255|0, 0, 0), 0\.95\)$/);
		await world.shot("header-week-light");
		await browser.colorScheme("dark");
		// Facelift's red is lighter in dark: there black reads better.
		await browser.wait(`getComputedStyle(document.querySelector('${mark}')).color.startsWith("rgba(0, 0, 0")`);
		await world.shot("header-week-dark");
		await browser.colorScheme("light");
		world.clean();
	});

	it("H2 lists the views, the number of days and the settings, and each does what it says", async () => {
		const { browser } = world;
		await openMenu();
		const rows = () =>
			browser.evaluate<[string, boolean][]>(
				'[...document.querySelectorAll("[data-calendar-switch]")].map((row) => [row.textContent, row.querySelector("svg") !== null && row.hasAttribute("data-active")])',
			);
		assert.deepEqual(await rows(), [
			["Day1 or D", false],
			["3 Days", false],
			["Week0 or W", true],
			["MonthM", false],
			["Number of days", false],
		]);
		await world.shot("view-menu-light");
		await browser.escape();
		await browser.wait(`!${has(ROW)}`);

		for (const view of ["day", "3day", "week"] as const) {
			await choose(view);
			await shows(view, keysOf(view, today), today);
		}
		await openDays();
		assert.deepEqual(
			await browser.evaluate(
				'[...document.querySelectorAll("[data-calendar-days]")].map((row) => Number(row.dataset.calendarDays))',
			),
			[2, 3, 4, 5, 6, 7, 8, 9],
		);
		await world.shot("view-menu-days-light");
		await browser.click('[data-calendar-days="7"]');
		await shows("days", keysOf("days", today, 7), today);
		assert.equal((await browser.text(SWITCHER)).trim(), "7 Days");

		// Both settings in one visit; seven days asked for stay seven.
		await openSettings();
		await browser.click("[data-calendar-weekends]");
		await browser.click("[data-calendar-week-numbers]");
		const number = (date: Date) =>
			`document.querySelector("[data-calendar-head]").previousElementSibling.textContent === "W${isoWeek(date)}"`;
		await browser.wait(number(today));
		await world.shot("view-menu-settings-light");
		await browser.escape();
		assert.equal((await heads()).length, 7);
		await choose("week");
		const week = keysOf("week", today, undefined, false);
		assert.equal(week.length, 5);
		await shows("week", week, today);

		// A day the week leaves out is shown by itself.
		const saturday = addDays(today, ((6 - today.getDay() + 7) % 7) + 7);
		await world.task("Water the garden", { plan: { start: saturday.setHours(9, 0, 0, 0), minutes: 30 } });
		await browser.wait(has(`[data-calendar-heading="${dayKey(saturday)}"]`));
		await browser.click(`[data-calendar-heading="${dayKey(saturday)}"]`);
		await shows("day", [dayKey(saturday)], saturday);
		world.clean();
	});

	it("H3 goes by days and weeks, in a month by months, and back to today, the title with it", async () => {
		const { browser } = world;
		const shift = (name: string) => browser.click(`[data-calendar-${name}]`);
		await choose("3day");
		await shows(
			"3day",
			[-1, 0, 1].map((days) => dayKey(addDays(today, days))),
			today,
		);
		let date = today;
		for (const [name, by] of [
			["next", 1],
			["next-week", 7],
			["next-week", 7],
			["next-week", 7],
			["next-week", 7],
			["next-week", 7],
			["previous", -1],
			["previous-week", -7],
		] as const) {
			await shift(name);
			date = addDays(date, by);
			await shows("3day", keysOf("3day", date), date);
		}
		// The day stays when the view changes.
		await choose("day");
		await shows("day", [dayKey(date)], date);
		await shift("today");
		await shows("day", [dayKey(today)], today);

		await choose("month");
		await shows("month", [], today);
		assert.equal(await browser.evaluate(has("[data-calendar-previous-week]")), false);
		assert.equal(await browser.evaluate(has("[data-calendar-next-week]")), false);
		await world.shot("header-month-light");
		await shift("next");
		await shows("month", [], addMonths(today, 1));
		await shift("today");
		await shift("previous");
		await shows("month", [], addMonths(today, -1));
		world.clean();
	});

	it("H4 keeps the view and its settings over a reload, and has keys for them in the pane alone", async () => {
		const { browser } = world;
		await focusPane();
		for (const [key, view, count] of [
			["d", "day"],
			["w", "week"],
			["5", "days", 5],
			["1", "day"],
			["0", "week"],
			["m", "month"],
			["9", "days", 9],
		] as const) {
			await press(key);
			await shows(view, view === "month" ? [] : keysOf(view, today, count), today);
		}
		await press("0");
		// Shift with Ctrl.
		await press("e", 8 + 2);
		await shows("week", keysOf("week", today, undefined, false), today);
		await openSettings();
		await browser.click("[data-calendar-week-numbers]");
		await browser.escape();
		await press("6");
		await shows("days", keysOf("days", today, 6), today);
		await browser.reload();
		await browser.wait(has(GRID));
		await shows("days", keysOf("days", today, 6), today);
		await choose("week");
		await shows("week", keysOf("week", today, undefined, false), today);
		assert.equal(
			await browser.evaluate('document.querySelector("[data-calendar-head]").previousElementSibling.textContent'),
			`W${isoWeek(today)}`,
		);

		await browser.click(COMPOSER);
		for (const key of ["d", "m", "3"]) await press(key);
		await browser.wait(`document.querySelector('${COMPOSER}').textContent.includes("dm3")`);
		await shows("week", keysOf("week", today, undefined, false), today);

		// Nor while a field of the calendar's own dialog has the focus.
		await browser.click("[data-calendar-new]");
		await browser.type("[data-automation-task-field]", "x");
		await press("d");
		await browser.wait(`document.querySelector("[data-automation-task-field]").value.endsWith("d")`);
		assert.equal(await browser.evaluate(`document.querySelector('${GRID}').dataset.calendarView`), "week");
		await browser.evaluate(FORGET);
		world.clean();
	});

	it("H5 fits a 420 px pane and a phone: one row without the week arrows, the first view by the width", async () => {
		const { browser } = world;
		await browser.size({ ...DESKTOP, width: 1480 });
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = "inline-size: 420px"`);
		const fits = async (name: string) => {
			const { browser } = world;
			const pane = await box(PANE);
			const row = [TITLE, SWITCHER, "[data-calendar-today]", "[data-calendar-previous]", "[data-calendar-next]"];
			const boxes = await Promise.all(row.map(box));
			for (const [index, part] of boxes.entries()) {
				assert.ok(part.width > 0 && part.left >= pane.left && part.right <= pane.right, `${name}: ${row[index]}`);
				assert.ok(part.top >= pane.top + 12 && part.bottom <= pane.top + 48, `${name}: ${row[index]} in the row`);
			}
			for (const week of ["previous", "next"])
				assert.equal((await box(`[data-calendar-${week}-week]`)).width, 0, `${name}: no week arrows`);
			const wider = await browser.evaluate<string[]>(
				`(() => { const pane = document.querySelector('${PANE}'); const { left, right } = pane.getBoundingClientRect(); ` +
					`return [...pane.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest("[data-calendar-menu]") && (r.left < left - 0.5 || r.right > right + 0.5); }).map((e) => e.outerHTML.slice(0, 80)); })()`,
			);
			assert.deepEqual(wider, [], name);
			assert.equal(
				await browser.evaluate(
					`(() => { const p = document.querySelector('${PANE}'); return p.scrollWidth - p.clientWidth; })()`,
				),
				0,
			);
		};

		assert.equal((await box(PANE)).width, 420);
		await shows("3day", keysOf("3day", today), today);
		await fits("420 px");
		await world.shot("header-narrow-light");
		await focusPane();
		await press("9");
		await shows("days", keysOf("days", today, 9), today);
		await fits("420 px, 9 days");
		await browser.evaluate(FORGET);

		await browser.size(PHONE);
		await browser.reload();
		await browser.wait(has(GRID));
		await world.still();
		await shows("day", [dayKey(today)], today);
		await fits("a phone");
		await world.shot("header-phone-light");

		// The menu has no room beside it: its submenus open in it.
		await openMenu();
		const tap = async (selector: string) => {
			const { left, top, width, height } = await box(selector);
			const touchPoints = [{ x: left + width / 2, y: top + height / 2 }];
			await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
			await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		};
		await tap('[data-calendar-switch="days"]');
		await browser.wait(has('[data-calendar-days="9"]'));
		await world.shot("view-menu-phone-light");
		for (const selector of ['[data-calendar-days="2"]', '[data-calendar-days="9"]', ROW]) {
			const { left, right, bottom } = await box(selector);
			assert.ok(left >= 0 && right <= PHONE.width && bottom <= PHONE.height, `${selector} is in view`);
		}
		await tap('[data-calendar-days="2"]');
		await shows("days", keysOf("days", today, 2), today);
		await fits("a phone, 2 days");
		world.clean();
	});
});
