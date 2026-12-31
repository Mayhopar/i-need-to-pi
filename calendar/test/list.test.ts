// The line between the list and the calendar in a real page: dragged with a mouse and with a finger, by the keyboard, to
// the edge and back; the button that folds the list; and what is kept over a reload. How to run it: world.ts.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ahead, has, MENU, openWorld, PANE, SKIP, says, type World } from "./world.ts";

const GRID = `${PANE} [data-calendar-grid]`;
const LINE = `${PANE} [data-calendar-divider]`;
const FOLD = `${PANE} [data-calendar-list]`;
/** A window whose pane has the list at the left. */
const WIDE = { width: 2800, height: 900, phone: false } as const;
const FORGET =
	'for (const key of Object.keys(localStorage)) if (key.includes("local.calendar")) localStorage.removeItem(key)';

describe("the list beside and below the calendar", { skip: SKIP }, () => {
	let world: World;
	before(async () => {
		world = await openWorld({ bundle: "looks", viewport: WIDE });
		await world.stage();
	});
	beforeEach(async () => {
		await world.browser.evaluate(FORGET);
		await world.browser.size(WIDE);
		await world.open();
		await world.browser.reload();
		await world.browser.wait(has(LINE));
		await world.still();
	});
	after(() => world?.close());

	const settle = () => world.browser.evaluate("new Promise((done) => setTimeout(done, 80))");
	const centre = async (selector: string) => {
		const { x, y, width, height } = await world.browser.box(selector);
		return { x: x + width / 2, y: y + height / 2 };
	};
	const shown = () => world.browser.evaluate<boolean>(`document.querySelector('${MENU}').getClientRects().length > 0`);
	/** Drags the line by `dx` and `dy` with a mouse. */
	const drag = async (dx: number, dy: number, held?: () => Promise<void>) => {
		const { x, y } = await centre(LINE);
		await world.dragPointer(LINE, x + dx, y + dy, held);
		await settle();
	};
	const finger = (type: string, x?: number, y?: number) =>
		world.browser.call("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });

	it("L1 is dragged left and right in a wide pane, the calendar taking the rest, and kept over a reload", async () => {
		const { browser } = world;
		const pane = await browser.box(PANE);
		assert.equal((await browser.box(MENU)).width, 260);
		await drag(120, 0);
		const [menu, grid] = [await browser.box(MENU), await browser.box(GRID)];
		assert.ok(Math.abs(menu.width - 380) <= 1, `${menu.width}`);
		assert.ok(Math.abs(grid.x + grid.width - pane.x - pane.width) <= 1 && grid.x >= menu.x + menu.width);
		await world.shotOfPane("list-wide-light");
		await browser.reload();
		await browser.wait(has(LINE));
		await world.still();
		assert.ok(Math.abs((await browser.box(MENU)).width - 380) <= 1);
		await drag(-1000, 0);
		assert.equal(await shown(), false);
		world.clean();
	});

	it("L2 is dragged up and down with a finger on a phone, and nothing scrolls or plans meanwhile", async () => {
		const { browser } = world;
		await browser.size(PHONE);
		await world.open();
		const before = await browser.box(MENU);
		const from = await centre(LINE);
		assert.ok((await browser.box(LINE)).height >= 20, "a finger finds it");
		await finger("touchStart", from.x, from.y);
		for (let step = 1; step <= 8; step++) await finger("touchMove", from.x, from.y - step * 15);
		await finger("touchEnd");
		await settle();
		const after = await browser.box(MENU);
		assert.ok(Math.abs(after.height - before.height - 120) <= 2, `${before.height} to ${after.height}`);
		await world.shotOfPane("list-phone-light");
		// The list's button takes no letter of the day from the title, down to a small phone.
		for (const width of [390, 375]) {
			await browser.size({ ...PHONE, width });
			await settle();
			const cut = await browser.evaluate<number>(
				`(() => { const title = document.querySelector("[data-calendar-title]"); title.textContent = "Wed, Nov 30"; return title.scrollWidth - title.clientWidth; })()`,
			);
			assert.ok(cut <= 0, `${width} px: ${cut} px of the title are cut`);
		}
		await browser.size(PHONE);
		await settle();
		const low = await centre(LINE);
		await finger("touchStart", low.x, low.y);
		for (let step = 1; step <= 10; step++) await finger("touchMove", low.x, low.y + step * 60);
		await finger("touchEnd");
		await settle();
		assert.equal(await shown(), false);
		const pane = await browser.box(PANE);
		const line = await browser.box(LINE);
		assert.ok(line.y + line.height <= pane.y + pane.height + 1, "the line stays, to open it again");
		await world.shotOfPane("list-phone-folded-light");
		world.clean();
	});

	it("L3 folds and opens by its button, the calendar taking the whole pane, and stays folded over a reload", async () => {
		const { browser } = world;
		const pane = await browser.box(PANE);
		const expanded = () => browser.evaluate(`document.querySelector('${FOLD}').getAttribute("aria-expanded")`);
		assert.equal(await expanded(), "true");
		await drag(60, 0);
		await browser.click(FOLD);
		await settle();
		assert.equal(await shown(), false);
		assert.equal(await expanded(), "false");
		assert.ok((await browser.box(GRID)).width >= pane.width - 8);
		await world.shotOfPane("list-folded-light");
		await browser.reload();
		await browser.wait(has(FOLD));
		await world.still();
		assert.equal(await shown(), false);
		await browser.click(FOLD);
		await settle();
		assert.ok(Math.abs((await browser.box(MENU)).width - 320) <= 1, "as wide as it was");
		world.clean();
	});

	it("L4 opens again when its line is dragged back from the edge, and Escape puts it where it was", async () => {
		const { browser } = world;
		await browser.click(FOLD);
		await settle();
		await drag(300, 0);
		assert.ok(await shown());
		assert.ok(Math.abs((await browser.box(MENU)).width - 300) <= 1);
		await drag(100, 0, async () => {
			assert.ok(Math.abs((await browser.box(MENU)).width - 400) <= 1, "it moves with the pointer");
			await browser.escape();
		});
		assert.ok(Math.abs((await browser.box(MENU)).width - 300) <= 1);
		world.clean();
	});

	it("L5 goes by the arrow keys, and Enter folds and opens it", async () => {
		const { browser } = world;
		const key = async (name: string) => {
			for (const type of ["rawKeyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: name,
					code: name,
					windowsVirtualKeyCode: KEYS[name],
				});
			await settle();
		};
		await browser.evaluate(`document.querySelector('${LINE}').focus()`);
		await key("ArrowRight");
		await key("ArrowRight");
		assert.equal((await browser.box(MENU)).width, 292);
		await key("ArrowLeft");
		assert.equal((await browser.box(MENU)).width, 276);
		await key("Enter");
		assert.equal(await shown(), false);
		await key("Enter");
		assert.equal((await browser.box(MENU)).width, 276);
		world.clean();
	});

	const BAR = `${PANE} [data-calendar-bar]`;
	const TITLE = `${PANE} [data-calendar-title]`;
	/** Drags `selector` by `dx` and `dy` with a mouse. */
	const pull = async (selector: string, dx: number, dy: number, held?: () => Promise<void>) => {
		const { x, y } = await centre(selector);
		await world.dragPointer(selector, x + dx, y + dy, held);
		await settle();
	};
	const listAt = async () => {
		const [pane, menu, grid] = [
			await world.browser.box(PANE),
			await world.browser.box(MENU),
			await world.browser.box(GRID),
		];
		const near = (a: number, b: number) => Math.abs(a - b) <= 1;
		if (near(menu.width, pane.width)) return menu.y < grid.y && near(menu.y, pane.y) ? "top" : "bottom";
		return menu.x < grid.x && near(menu.x, pane.x) ? "left" : "right";
	};

	it("L7 is dragged to the right by its bar and stays there, its line and its button on that side", async () => {
		const { browser } = world;
		const pane = await browser.box(PANE);
		assert.equal(await listAt(), "left");
		await pull(BAR, 200, 0);
		assert.equal(await listAt(), "left", "not past the middle");
		await pull(BAR, pane.width - 300, 0, async () => {
			const { x, width } = await browser.box(MENU);
			assert.ok(x > pane.x + pane.width / 2 - width, "it goes with the pointer");
		});
		assert.equal(await listAt(), "right");
		const menu = await browser.box(MENU);
		assert.ok(Math.abs(menu.x + menu.width - pane.x - pane.width) <= 1 && menu.width === 260);
		await world.shotOfPane("list-right-light");
		// The line is at its left now: to the left is larger.
		await drag(-80, 0);
		assert.ok(Math.abs((await browser.box(MENU)).width - 340) <= 1);
		await browser.reload();
		await browser.wait(has(LINE));
		await world.still();
		assert.equal(await listAt(), "right");
		assert.ok((await browser.box(FOLD)).x > (await browser.box(TITLE)).x);
		await browser.click(FOLD);
		await settle();
		assert.ok((await browser.box(GRID)).width >= pane.width - 8);
		world.clean();
	});

	it("L8 is dragged to the top with a finger on a phone, and back to the bottom", async () => {
		const { browser } = world;
		await browser.size(PHONE);
		await world.open();
		assert.equal(await listAt(), "bottom");
		const swipe = async (selector: string, dy: number) => {
			const from = await centre(selector);
			await finger("touchStart", from.x, from.y);
			for (let step = 1; step <= 10; step++) await finger("touchMove", from.x, from.y + (dy * step) / 10);
			await finger("touchEnd");
			await settle();
		};
		await swipe(BAR, -420);
		assert.equal(await listAt(), "top");
		await world.shotOfPane("list-phone-top-light");
		const before = (await browser.box(MENU)).height;
		await swipe(LINE, 90);
		assert.ok(Math.abs((await browser.box(MENU)).height - before - 90) <= 2, "down is larger now");
		await swipe(BAR, 480);
		assert.equal(await listAt(), "bottom");
		// A wide pane keeps its own side.
		await browser.size(WIDE);
		await world.open();
		assert.equal(await listAt(), "left");
		world.clean();
	});

	it("L9 changes places too when the calendar is dragged by its title, and not after Escape", async () => {
		const { browser } = world;
		await pull(TITLE, -260, 0, async () => {
			await browser.escape();
		});
		assert.equal(await listAt(), "left");
		await pull(TITLE, -260, 0);
		assert.equal(await listAt(), "right");
		await pull(TITLE, 260, 0);
		assert.equal(await listAt(), "left");
		world.clean();
	});

	it("L10 changes places by its button, for a keyboard, and a drag of it is no press", async () => {
		const { browser } = world;
		const SWAP = `${PANE} [data-calendar-swap]`;
		const label = () => browser.evaluate(`document.querySelector('${SWAP}').getAttribute("aria-label")`);
		assert.equal(await label(), "Move the list to the right");
		await browser.click(SWAP);
		await settle();
		assert.equal(await listAt(), "right");
		assert.equal(await label(), "Move the list to the left");
		await pull(SWAP, -60, 0);
		assert.equal(await listAt(), "right");
		await browser.evaluate(`document.querySelector('${SWAP}').focus()`);
		await browser.enter();
		await settle();
		assert.equal(await listAt(), "left");
		world.clean();
	});

	it("L6 says a refusal also while the list is folded", async () => {
		const { browser } = world;
		const id = await world.automation("Feed the fish", { first: ahead(1, 9), every: 1440 });
		await browser.click("[data-calendar-switcher]");
		await browser.click('[data-calendar-switch="3day"]');
		await browser.click(FOLD);
		await settle();
		const block = `${GRID} [data-calendar-item="automation:${id}"]:not([data-calendar-computed])`;
		await browser.wait(has(block));
		await browser.evaluate(`document.querySelector(${JSON.stringify(block)}).scrollIntoView({ block: "center" })`);
		await settle();
		const yesterday = await centre(`${GRID} [data-calendar-day]`);
		await world.dragPointer(block, yesterday.x, (await centre(block)).y);
		await browser.wait(says("[data-calendar-error]", "That time is over"));
		assert.equal(await shown(), false);
		world.clean();
	});
});

const KEYS: Readonly<Record<string, number>> = { ArrowLeft: 37, ArrowRight: 39, Enter: 13 };
