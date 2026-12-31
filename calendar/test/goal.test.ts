// The whole together, as the person has it: the calendar with the bundle's looks and the Automation plugin, from its row
// in Framelift's launcher to one story over the board, the menu and the calendar, and the pictures to hold beside the
// owner's Calendar app. How to run it: world.ts.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { Card, Plan, TaskId } from "../../tasks/contract.ts";
import { addDays, dayKey } from "../dates.ts";
import type { AutomationId } from "../vendor/automation/contract.ts";
import { ahead, has, itemOf, MENU, openWorld, PANE, SKIP, says, type World } from "./world.ts";

const GRID = `${PANE} [data-calendar-grid]`;
const TO_PLAN = `${MENU} [data-calendar-section="toPlan"]`;
const PLANNED = `${MENU} [data-calendar-section="planned"]`;
const GHOST = "[data-calendar-ghost]";
const LIT = "[data-lit]";
const CALENDAR = "local.calendar.pane";
const TASKS = "local.tasks.pane";

type Point = { readonly x: number; readonly y: number };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Waits until `read` answers `wanted`; fails with what it answers instead. */
const becomes = async (read: () => Promise<unknown>, wanted: unknown) => {
	for (const until = Date.now() + 15_000; ; await wait(50)) {
		const now = await read();
		if (isDeepStrictEqual(now, wanted)) return;
		if (Date.now() > until) assert.deepEqual(now, wanted);
	}
};
const onDay = (days: number) => `${GRID} [data-calendar-day="${dayKey(new Date(ahead(days, 0)))}"]`;

/** What the tests do with the page of a world. */
function handsOn({ browser }: World) {
	const mouse = (type: string, { x, y }: Point, buttons: 0 | 1) =>
		browser.call("Input.dispatchMouseEvent", {
			type,
			x,
			y,
			buttons,
			button: type === "mouseMoved" && buttons === 0 ? "none" : "left",
			clickCount: type === "mouseMoved" ? 0 : 1,
		});
	const hands = {
		waitCount: (selector: string, wanted: number) =>
			browser.wait(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${wanted}`),
		/** The pointer where it hovers nothing. */
		leave: async () => {
			await mouse("mouseMoved", { x: 5, y: 5 }, 0);
			await hands.waitCount(LIT, 0);
		},
		/** Chooses a view by its key. */
		look: async (name: string) => {
			await browser.evaluate(`document.querySelector('${GRID}').parentElement.focus()`);
			const event = { key: name, windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0), text: name };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
		},
		scrollTo: (top: number) =>
			browser.evaluate(
				`void (document.querySelector("[data-calendar-axis]").parentElement.parentElement.scrollTop = ${top})`,
			),
		/** Where `hours` of a day are in the window. */
		at: async (days: number, hours: number): Promise<Point> => {
			const { x, y, width } = await browser.box(onDay(days));
			return { x: Math.round(x + width / 2), y: Math.round(y + hours * 60) };
		},
		middle: async (selector: string): Promise<Point> => {
			await browser.wait(has(selector));
			const { x, y, width, height } = await browser.box(selector);
			return { x: x + width / 2, y: y + height / 2 };
		},
		/** Drags with the pointer: `rest` before it moves, `held` before it is let go. */
		drag: async (from: Point, to: Point, held: () => Promise<unknown>, rest = 200) => {
			await mouse("mouseMoved", from, 0);
			await mouse("mousePressed", from, 1);
			await wait(rest);
			for (let step = 1; step <= 5; step++)
				await mouse(
					"mouseMoved",
					{ x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 },
					1,
				);
			await held();
			await mouse("mouseReleased", to, 0);
		},
	};
	return hands;
}

describe("the calendar in the whole bundle", { skip: SKIP }, () => {
	let world: World;
	let hands: ReturnType<typeof handsOn>;
	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: { width: 1800, height: 1600, phone: false } });
		hands = handsOn(world);
	});
	after(() => world?.close());

	it("Z1 opens from Framelift's Apps list, after Tasks, and can be pinned", async () => {
		const { browser } = world;
		const list = "[data-coding-session] [data-frame-apps]";
		const pin = `[data-frame-pin="${CALENDAR}"]`;
		const pinned = `[data-frame-pinned="${CALENDAR}"]`;
		await browser.click(`[data-pane-close="side:${CALENDAR}"]`);
		await browser.wait(`!${has(PANE)} && ${has('[data-frame-panel-toggle][aria-pressed="false"]')}`);
		await browser.click("[data-frame-panel-toggle]");
		await browser.wait(has(`${list} ${pin}`));
		assert.deepEqual(
			await browser.evaluate(
				`[...document.querySelector('${list} section[aria-label="Apps"]').querySelectorAll("[data-frame-app]")].map((row) => row.dataset.frameApp)`,
			),
			[TASKS, CALENDAR],
		);
		assert.equal(
			await browser.text(`${list} [data-frame-app="${CALENDAR}"] button:not([data-frame-pin])`),
			"Calendar",
		);
		await browser.click(pin);
		await browser.wait(has(`${pin}[aria-pressed="true"]`));
		await browser.wait(has(`${pinned}[aria-pressed="false"]`));
		await browser.click(`${list} [data-frame-app="${CALENDAR}"] button:not([data-frame-pin])`);
		await browser.wait(`${has(GRID)} && !${has(list)}`);
		await browser.wait(has(`${pinned}[aria-pressed="true"]`));
		// Its button closes and opens it.
		await browser.click(pinned);
		await browser.wait(`!${has(PANE)}`);
		await browser.click(pinned);
		await browser.wait(has(GRID));
		world.clean();
	});

	it("Z2 takes a card from the board through the calendar and off it again, and an automation to tomorrow", async () => {
		const { browser, page, chat } = world;
		const { at, drag, leave, look, middle, scrollTo, waitCount } = hands;
		const task: TaskId = await world.task("Paint the fence", { column: "review" });
		const other = await world.task("Paint the fence");
		const daily: AutomationId = await world.automation("Water the plants", { first: ahead(3, 9) });
		const card = async (id = task): Promise<Card | undefined> =>
			(await world.onBoard((board, ctx) => board.list({}, ctx))).find((each) => each.id === id);
		/** The server comes to have the task in `column`, planned like this, with no session started. */
		const stands = (plan: Plan | undefined, column = "review") =>
			becomes(async () => {
				const now = await card();
				return [now?.column, now?.plan?.start, now?.plan?.minutes, now?.session];
			}, [column, plan?.start, plan?.minutes, undefined]);
		const nextRun = async () => {
			let timing: { readonly nextAt: number; readonly runs: number } | undefined;
			await world.editAutomation(daily, async (edit) => {
				timing = edit.timing.value;
			});
			return [timing?.nextAt, timing?.runs];
		};
		const row = itemOf("task", task, MENU);
		const block = (days: number) => `${onDay(days)} ${itemOf("task", task)}`;

		// The calendar beside the chat, the board under it. The window is high enough for no drag to scroll the hours.
		for (const pane of [CALENDAR, TASKS]) await page.open(`/at/w/${chat}/-/~side/${pane}?app=pi.coding.app`);
		await browser.wait(has(`[data-pane-tab="side:${TASKS}"]`));
		await browser.drag(`[data-pane-tab="side:${TASKS}"]`, 1450, 1550);
		await browser.wait(`${has(PANE)} && ${has(`[data-tasks-card="${task}"]`)}`);
		await world.still();
		await look("4");
		await waitCount("[data-calendar-day]", 4);
		await scrollTo(500);
		await browser.wait(
			`${has(`${TO_PLAN} ${itemOf("task", task)}`)} && ${has(`${onDay(3)} ${itemOf("automation", daily)}`)}`,
		);

		// Dragged from the board, it is in the menu and in the calendar, half an hour long.
		await browser.evaluate(
			`document.querySelector('[data-tasks-card="${task}"]').scrollIntoView({ block: "center", inline: "center" })`,
		);
		const drop = await at(1, 9.5);
		await world.dragNative(`[data-tasks-card="${task}"]`, drop.x, drop.y, has(`${onDay(1)} ${GHOST}`));
		await stands({ start: ahead(1, 9.5), minutes: 30 });
		await browser.wait(`${has(`${PLANNED} ${itemOf("task", task)}`)} && ${has(block(1))}`);
		assert.equal((await card(other))?.plan, undefined);

		// Lit both ways, and nothing else with it.
		for (const [hovered, lit] of [
			[row, block(1)],
			[block(1), row],
		] as const) {
			await leave();
			await world.hover(hovered);
			await browser.wait(`${has(`${lit}${LIT}`)} && ${has(`${hovered}${LIT}`)}`);
			await waitCount(LIT, 2);
		}
		await leave();

		// Moved to another day and time.
		await drag(await middle(block(1)), await at(2, 11.25), () => browser.wait(has(`${onDay(2)} ${GHOST}`)));
		await stands({ start: ahead(2, 11), minutes: 30 });
		await browser.wait(has(block(2)));

		// Made an hour longer by its end.
		const edge = await middle(`${block(2)} [data-calendar-resize="end"]`);
		await drag(
			edge,
			{ ...edge, y: edge.y + 60 },
			() => browser.wait(`document.querySelector('${block(2)}').getBoundingClientRect().height === 88`),
			0,
		);
		await stands({ start: ahead(2, 11), minutes: 90 });

		// Ticked done: it stays on the calendar and leaves the menu; and back to where it was.
		await browser.click(`${block(2)} [data-calendar-check]`);
		await stands({ start: ahead(2, 11), minutes: 90 }, "done");
		await browser.wait(`${has(`${block(2)}[data-calendar-done]`)} && !${has(row)}`);
		await browser.click(`${block(2)} [data-calendar-check]`);
		await stands({ start: ahead(2, 11), minutes: 90 });
		await browser.wait(`${has(`${block(2)}:not([data-calendar-done])`)} && ${has(row)}`);

		// The automation beside it, to tomorrow; it has not run.
		await drag(await middle(`${onDay(3)} ${itemOf("automation", daily)}`), await at(1, 10.25), () =>
			browser.wait(has(`${onDay(1)} ${GHOST}`)),
		);
		await browser.wait(has(`${onDay(1)} ${itemOf("automation", daily)}:not([data-calendar-computed])`));
		await becomes(nextRun, [ahead(1, 10), 0]);
		await stands({ start: ahead(2, 11), minutes: 90 });
		await leave();
		await world.shot("story");

		// And off again.
		const menu = await browser.box(MENU);
		await drag(await at(2, 11.75), { x: menu.x + menu.width / 2, y: menu.y + menu.height / 2 }, () =>
			browser.wait(has("[data-calendar-follower]")),
		);
		await stands(undefined);
		await browser.wait(`${has(`${TO_PLAN} ${itemOf("task", task)}`)} && !${has(itemOf("task", task, GRID))}`);
		assert.deepEqual(await nextRun(), [ahead(1, 10), 0]);
		await waitCount(`${GHOST}, [data-calendar-follower], [data-calendar-dragged], [data-calendar-error]`, 0);
		world.clean();
	});
});

describe("the pictures beside the owner's Calendar app", { skip: SKIP }, () => {
	let world: World;
	/** The Wednesday that is his 30 December, with the days around it in one week and none of them over. */
	const wednesday = addDays(new Date(), 2 + ((3 - addDays(new Date(), 2).getDay() + 7) % 7));
	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: { width: 3420, height: 900, phone: false } });
		await world.stage(wednesday);
	});
	after(() => world?.close());

	it("Z3 draws narrow, wide, month and hover, in light and dark, with no words over others", async () => {
		const { browser } = world;
		const { leave, look, scrollTo, waitCount } = handsOn(world);
		/** What sticks out of the pane, and blocks of a day that lie over one another. */
		const wrong = () =>
			browser.evaluate<string[]>(
				`(() => { const pane = document.querySelector('${PANE}'); const { left, right } = pane.getBoundingClientRect(); ` +
					`const wider = [...pane.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5); }); ` +
					`const over = [...pane.querySelectorAll("[data-calendar-day]")].flatMap((day) => { const all = [...day.querySelectorAll("[data-calendar-item]")]; return all.filter((a, i) => all.slice(i + 1).some((b) => { const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()]; return p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5; })); }); ` +
					"return [...wider, ...over].map((e) => e.outerHTML.slice(0, 120)); })()",
			);
		/** Words cut inside their first letter: too narrow for one and the dots. */
		const cut = () =>
			browser.evaluate<string[]>(
				`[...document.querySelectorAll('${GRID} [data-calendar-item] button span')].filter((e) => e.childElementCount === 0 && e.textContent && e.scrollWidth > e.clientWidth && e.clientWidth < 20 && getComputedStyle(e).visibility === "visible").map((e) => e.textContent)`,
			);
		const pictures = async (name: string) => {
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await browser.wait(`matchMedia("(prefers-color-scheme: ${scheme})").matches`);
				// The colours ease from one scheme to the other.
				await wait(400);
				await world.shotOfPane(`${name}-${scheme}`);
			}
			assert.deepEqual(await wrong(), [], name);
			assert.deepEqual(await cut(), [], name);
		};
		const week = `[data-calendar-heading="${dayKey(wednesday)}"]`;
		// The rows come one by one, and each moves those under it.
		await waitCount(`${MENU} [data-calendar-item]`, 11);
		await world.still();
		await browser.click(week);

		await look("w");
		await waitCount("[data-calendar-day]", 7);
		await waitCount(`${GRID} [data-calendar-item]`, 11);
		await scrollTo(460);
		await leave();
		await pictures("wide");
		// The narrowest pane that opens with a week.
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = "inline-size: 900px"`);
		await browser.wait(`document.querySelector('${PANE}').getBoundingClientRect().width === 900`);
		await waitCount("[data-calendar-day]", 7);
		assert.deepEqual(await cut(), []);
		await browser.evaluate(`document.querySelector('${PANE}').style.cssText = ""`);

		await browser.click("[data-calendar-switcher]");
		await browser.click('[data-calendar-switch="3day"]');
		await waitCount("[data-calendar-day]", 3);
		await scrollTo(460);
		await browser.evaluate(
			`[...document.querySelectorAll('${GRID} [data-calendar-item]')].find((block) => block.textContent.includes("Plan the week")).setAttribute("data-test-plan", "")`,
		);
		await world.hover("[data-test-plan]");
		await waitCount(LIT, 2);
		assert.ok(await browser.evaluate(says(`${MENU} ${LIT}`, "Plan the week")));
		await pictures("hover");

		await look("m");
		await waitCount("[data-calendar-day]", 42);
		await leave();
		await pictures("month");

		// As wide as his on a phone.
		await browser.size({ ...PHONE, width: 420, height: 860 });
		await world.open();
		await look("d");
		await waitCount("[data-calendar-day]", 1);
		await browser.click(week);
		await browser.wait(has(`[data-calendar-day="${dayKey(wednesday)}"]`));
		await scrollTo(560);
		await pictures("narrow");
		world.clean();
	});
});
