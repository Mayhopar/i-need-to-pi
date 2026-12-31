// The world of the calendar's page tests: a copy of the bundle on Pi Roam's own test server, the Automation plugin
// beside it, a chat with the calendar open in a headless Chromium, and what it shows made through the server. A page
// test is skipped unless asked for, as the task board's are:
//
//   PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<a Chromium> \
//     node --import @earendil-works/pi-roam/v1/testing/register --test calendar/test/app.test.ts
//
// The Automation plugin itself is for the tests alone: `AUTOMATION_HOW` puts it into node_modules, and without it they
// are skipped. `CALENDAR_SHOTS` (a folder) keeps screenshots.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochOf, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { Board, type Card, type Plan, type TaskId } from "../../tasks/contract.ts";
import { addDays, atMinutes, dayKey } from "../dates.ts";
import { type AutomationId, AutomationKind } from "../vendor/automation/contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const AUTOMATION = join(ROOT, "node_modules/badlogic-automation");
const AUTOMATION_HOW =
	"npm install --no-save --no-package-lock --ignore-scripts github:badlogic/pi-roam-automation#c67028500948c8c5cafb14057df8142e53a0e43c";

/** Why the page tests are skipped here, or `false`. */
export const SKIP: string | false =
	BROWSER_SKIP ||
	(existsSync(AUTOMATION) ? false : `node_modules/badlogic-automation is missing; to get it: ${AUTOMATION_HOW}`);

export const PANE = "[data-calendar-pane]";
export const MENU = "[data-calendar-menu]";
/** The chat's message box. */
export const COMPOSER = '[role="textbox"][aria-label="Message"]';

export type WorldOptions = {
	/**
	 * The bundle's plugins that load: `calendar` alone (Tasks is off, its folder still there), with `tasks` (the
	 * default), with the bundle's `looks` too, or `all` of them.
	 */
	readonly bundle?: "calendar" | "tasks" | "looks" | "all";
	/** Whether the Automation plugin is there; it is by default. */
	readonly automation?: boolean;
	readonly viewport?: typeof DESKTOP;
	readonly colorScheme?: "light" | "dark";
};

export type World = Awaited<ReturnType<typeof openWorld>>;

/** A place in the window. */
export type Point = { readonly x: number; readonly y: number };

const mouseOn = (
	browser: OpenedPage["browser"],
	type: string,
	{ x, y }: Point,
	buttons: 0 | 1 = 0,
	clickCount = type === "mouseMoved" ? 0 : 1,
) =>
	browser.call("Input.dispatchMouseEvent", {
		type,
		x,
		y,
		buttons,
		button: type === "mouseMoved" && buttons === 0 ? "none" : "left",
		clickCount,
	});

/** The world with a chat named "Issues", its calendar open. */
/** The Automation plugin, copied to `to` for a test server to load. */
export async function copyAutomation(to: string): Promise<string> {
	await cp(AUTOMATION, to, {
		recursive: true,
		dereference: true,
		filter: (from) => from === AUTOMATION || !LEFT_OUT.has(basename(from)),
	});
	return to;
}

/** An automation of the page's person in `chat`, first at `first`, then every `every` minutes (0: once). */
export const makeAutomation = (
	{ as, server }: OpenedPage,
	chat: WorkspaceId,
	name: string,
	{ first, every }: { first: number; every: number },
): Promise<AutomationId> =>
	server.host.root(async (ctx) => {
		const by = { kind: "person", person: as.person } as const;
		const input = { task: name, every, first: epochOf(first) };
		return (await makeThing(await ctx.get(Things, {}), AutomationKind, { workspace: chat, name, input, by }, ctx))
			.thing;
	}, context);

export async function openWorld(options: WorldOptions = {}) {
	const { bundle = "tasks", automation = true, viewport = DESKTOP, colorScheme = "light" } = options;
	const copies = await mkdtemp(join(tmpdir(), "calendar-"));
	let page: OpenedPage;
	try {
		const plugins = [await copyBundle(join(copies, "bundle"), bundle)];
		if (automation) {
			plugins.push(await copyAutomation(join(copies, "automation")));
		}
		page = await openPage(
			{ plugins: [...plugins, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme, idleMs: IDLE_MS },
			context,
		);
	} catch (error) {
		await rm(copies, { recursive: true, force: true });
		throw error;
	}
	const { browser, server } = page;
	const by = { kind: "person", person: page.as.person } as const;
	type Ctx = Parameters<Parameters<typeof server.host.root>[0]>[0];

	/** Runs `fn` as the page's person, over a link of their own: another client than the page. */
	const elsewhere = async <T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> =>
		(await server.client(page.as, context)).root(fn, context);
	const onBoard = <T>(fn: (board: Awaited<ReturnType<typeof boardOf>>, ctx: Ctx) => Promise<T>) =>
		elsewhere(async (ctx) => fn(await boardOf(ctx), ctx));
	const boardOf = (ctx: Ctx) => ctx.get(Board, {});

	const chat = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = { workspace: await things.pi({}, ctx), name: "Issues", input: {}, by };
		return (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace;
	}, context);

	/** The box of `selector`, once it is on the page and has a size: a pane or a chat may still load. */
	const boxOf = async (selector: string) => {
		const at = JSON.stringify(selector);
		await browser.wait(
			`(() => { const r = document.querySelector(${at})?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0; })()`,
		);
		return browser.box(selector);
	};

	const world = {
		page,
		browser,
		viewport,
		chat,
		onBoard,
		/** A task of the board, planned with a `plan`. */
		task: async (title: string, more: { plan?: Plan; column?: Card["column"] } = {}): Promise<TaskId> =>
			(await onBoard((board, ctx) => board.add({ title, ...more }, ctx))).id,
		plan: (task: TaskId, plan: Plan | null) => onBoard((board, ctx) => board.update({ task, plan }, ctx)),
		/** An automation in the chat, first at `first`, then every `every` minutes (0: once). */
		automation: (name: string, { first, every = 1440 }: { first: number; every?: number }): Promise<AutomationId> =>
			makeAutomation(page, chat, name, { first, every }),
		/** Runs `fn` with what Edit gives of an automation of the chat. */
		editAutomation: (thing: AutomationId, fn: (edit: AutomationEdit, ctx: Ctx) => Promise<unknown>) =>
			elsewhere(async (ctx) => {
				const held = await ctx.get(AutomationKind.contract, { workspace: chat, thing });
				await fn(withTicks(held, "edit")!, ctx);
			}),

		/**
		 * What the reference pictures of the owner's Calendar app show, with `day` as their 30 December. The automations
		 * are at the day before `day` and later, so that day must not be over.
		 */
		stage: async (day = addDays(new Date(), 2)) => {
			const at = (days: number, hours: number) => atMinutes(addDays(day, days), hours * 60);
			for (const [title, days, hours, minutes, column] of [
				["Write the release notes", 0, 10, 60, "backlog"],
				["Fix the header", 0, 10.5, 90, "backlog"],
				["Dark mode", 0, 13.75, 30, "backlog"],
				["Answer Kim", 0, 14, 30, "done"],
				["Plan the week", 1, 9, 45, "backlog"],
				["Review the invoice page", 1, 13, 120, "backlog"],
				["One", 1, 16, 30, "backlog"],
				["Two", 1, 17, 30, "backlog"],
			] as const)
				await world.task(title, { column, plan: { start: at(days, hours), minutes } });
			await world.task("Rate-limit the search");
			await world.automation("Standup", { first: at(-1, 9), every: 10_080 });
			await world.automation("Check the build", { first: at(0, 12), every: 10_080 });
			await world.automation("Look through issues", { first: at(1, 11), every: 0 });
		},

		/** Opens the calendar beside the chat, with what `open` names in it (`["task", id]`). */
		open: async (...open: readonly string[]) => {
			await page.open(["", "at", "w", chat, "-", "~side", "local.calendar.pane", ...open].join("/") + APP);
			await browser.wait(has(PANE));
			await world.still();
		},
		/**
		 * Waits until the pane is drawn whole: what it shows comes from several holds, and each may move the rest. The chat
		 * beside it (a phone shows one of them) takes the focus once it has loaded: a key pressed before would go astray.
		 */
		still: async () => {
			await browser.wait(`innerWidth < 768 || ${has(COMPOSER)}`);
			await browser.evaluate(PAINTED);
			const drawn = () =>
				browser.evaluate<string>(`document.querySelector(${JSON.stringify(PANE)})?.innerHTML ?? ""`);
			for (let before = ""; ; ) {
				const now = await drawn();
				if (now !== "" && now === before && !(await browser.evaluate<boolean>(EMPTY_MENU))) return;
				before = now;
				await new Promise((done) => setTimeout(done, 100));
			}
		},
		/**
		 * Drags natively (HTML5), as a card of the board is dragged. Chromium without a window drops `dragover`s, so the
		 * pointer is moved to and fro until `shown` holds; then `held` runs, and the drop follows.
		 */
		dragNative: async (selector: string, x: number, y: number, shown: string, held?: () => Promise<void>) => {
			await boxOf(selector);
			await browser.drag(selector, x, y, async () => {
				for (let nudge = 1; !(await browser.evaluate<boolean>(`Boolean(${shown})`)); nudge++) {
					assert.ok(nudge < 200, `the drag never showed ${shown}`);
					await mouse("mouseMoved", x + (nudge % 2), y, 1);
				}
				await held?.();
			});
		},
		/** Moves the mouse to the centre of `selector`, once it is there, scrolled into view. */
		hover: async (selector: string) => {
			await boxOf(selector);
			await browser.evaluate(
				`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "nearest", behavior: "instant" })`,
			);
			const box = await browser.box(selector);
			await mouse("mouseMoved", box.x + box.width / 2, box.y + box.height / 2, 0);
		},
		shot: async (name: string) => {
			const { CALENDAR_SHOTS } = process.env;
			if (CALENDAR_SHOTS) await browser.screenshot(join(CALENDAR_SHOTS, `${name}.png`));
		},
		/** A screenshot of the calendar's pane alone, as large as it is. */
		shotOfPane: async (name: string) => {
			const { CALENDAR_SHOTS } = process.env;
			if (!CALENDAR_SHOTS) return;
			const clip = { ...(await boxOf(PANE)), scale: 1 };
			// Cast: what DevTools answers.
			const { data } = (await browser.call("Page.captureScreenshot", { clip })) as { readonly data: string };
			await writeFile(join(CALENDAR_SHOTS, `${name}.png`), Buffer.from(data, "base64"));
		},
		/**
		 * Neither the page nor the server reported anything, but the calendar's wait for the board where Tasks is off: it
		 * goes on with it once Tasks is on, and the server reports a wait after 5 s.
		 */
		clean: () => {
			assert.deepEqual(browser.errors, []);
			const awaited = bundle === "calendar" ? "local.tasks.board" : undefined;
			assert.deepEqual(
				server.errors.filter(
					(it) => !(it.kind === "host" && it.error.kind === "unbound_long" && it.error.waitingFor === awaited),
				),
				[],
			);
		},
		close: async () => {
			await page.close(context);
			await rm(copies, { recursive: true, force: true });
		},
		/** Where the copy of the bundle is. */
		bundle: join(copies, "bundle"),
	};

	const mouse = (type: string, x: number, y: number, buttons: 0 | 1) => mouseOn(browser, type, { x, y }, buttons);

	await world.open();
	return world;
}

/**
 * How long a chat's worker stays without a page: longer than any file runs. After the 300 ms of Pi Roam's test server,
 * each reload may end the worker and start another; on a busy machine its end outlasts the 3 s it gets, and the server
 * then reports a worker that failed.
 */
const IDLE_MS = 30 * 60_000;

const APP = "?app=pi.coding.app";
/** In the page: whether the menu still loads. */
const EMPTY_MENU = `document.querySelector(${JSON.stringify(MENU)})?.childElementCount === 0`;

type AutomationEdit = NonNullable<ReturnType<typeof withTicks<typeof AutomationKind.contract, "edit">>>;

/** What no copy has. */
const LEFT_OUT: ReadonlySet<string> = new Set(["node_modules", "test", "e2e", "docs"]);

/**
 * The bundle as it is installed, in `to`: its manifest and its plugins' folders, never a `node_modules`. The manifest
 * lists the plugins asked for; the folders of the others that these import stay.
 */
async function copyBundle(to: string, bundle: NonNullable<WorldOptions["bundle"]>): Promise<string> {
	const manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
	const all: string[] = manifest.chord.plugins;
	const loaded = {
		calendar: ["calendar"],
		tasks: ["tasks", "calendar"],
		looks: ["facelift", "framelift", "tasks", "calendar"],
		all,
	}[bundle];
	for (const folder of new Set([...loaded, "tasks"]))
		await cp(join(ROOT, folder), join(to, folder), {
			recursive: true,
			filter: (from) => !LEFT_OUT.has(basename(from)),
		});
	await writeFile(join(to, "package.json"), JSON.stringify({ ...manifest, chord: { plugins: loaded } }));
	const inside = await readdir(to, { recursive: true });
	assert.deepEqual(
		inside.filter((path) => basename(path) === "node_modules"),
		[],
	);
	return to;
}

/** The moment `hours` on the day `days` from today, by the machine's clock. */
export const ahead = (days: number, hours: number): number => atMinutes(addDays(new Date(), days), hours * 60);

/** In the page: whether something matches `selector`. */
export const has = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** In the page: whether what matches `selector` says `words`. */
export const says = (selector: string, words: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(words)}) === true`;

/** What shows the item of a task or an automation, in `inside`. */
export const itemOf = (kind: "task" | "automation", id: string, inside = "") =>
	`${inside} [data-calendar-item="${kind}:${id}"]`.trim();

export const GRID = `${PANE} [data-calendar-grid]`;
export const GHOST = "[data-calendar-ghost]";
export const SELECTED = "[data-calendar-selected]";
export const LIT = "[data-lit]";
/** A window whose pane has the menu at the left and all of the header's arrows. */
export const WIDE = { width: 2800, height: 900, phone: false } as const;
/** In the page: what scrolls the hours. */
export const AREA = 'document.querySelector("[data-calendar-axis]").parentElement.parentElement';
/** In the page: the next frame is drawn. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";
/** The column or the cell of the day `days` from today. */
export const onDay = (days: number) => `${GRID} [data-calendar-day="${dayKey(new Date(ahead(days, 0)))}"]`;

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The keys with a name; any other is the character it writes. */
const NAMED: Readonly<Record<string, number>> = {
	Backspace: 8,
	Tab: 9,
	Enter: 13,
	Escape: 27,
	ArrowLeft: 37,
	ArrowUp: 38,
	ArrowRight: 39,
	ArrowDown: 40,
	Delete: 46,
};

/** What the page tests do with the page of the world `get` answers, which is there once the tests run. */
export function handsOn(get: () => World) {
	const mouse = (type: string, at: Point, buttons?: 0 | 1, clicks?: number) =>
		mouseOn(get().browser, type, at, buttons, clicks);
	const hands = {
		mouse,
		/** The pointer where it hovers nothing. */
		leave: () => mouse("mouseMoved", { x: 5, y: 5 }),
		/** Presses a key; `modifiers`: 2 for Ctrl, 8 for Shift, or their sum. */
		key: async (name: string, modifiers = 0) => {
			const { browser } = get();
			const named = NAMED[name];
			const event = {
				key: name,
				code: named ? name : /\d/.test(name) ? `Digit${name}` : name === " " ? "Space" : `Key${name.toUpperCase()}`,
				windowsVirtualKeyCode: named ?? name.toUpperCase().charCodeAt(0),
				modifiers,
			};
			const text = named === undefined && modifiers === 0 ? { text: name } : {};
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
		},
		/** Chooses a view by its key, with the focus in the pane. */
		look: async (name: string) => {
			await get().browser.evaluate(`document.querySelector('${GRID}').parentElement.focus()`);
			await hands.key(name);
		},
		count: (selector: string) =>
			get().browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`),
		waitCount: (selector: string, wanted: number) =>
			get().browser.wait(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${wanted}`),
		style: (selector: string, ...names: string[]) =>
			get().browser.evaluate<string[]>(
				`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return ${JSON.stringify(names)}.map((n) => s.getPropertyValue(n)); })()`,
			),
		scrollTo: (top: number) => get().browser.evaluate(`void (${AREA}.scrollTop = ${top})`),
		/** Shows the page in light or in dark. */
		scheme: async (name: "light" | "dark") => {
			await get().browser.colorScheme(name);
			await get().browser.wait(`matchMedia("(prefers-color-scheme: ${name})").matches`);
		},
		/** Where `hours` of a day are in the window. */
		at: async (days: number, hours: number): Promise<Point> => {
			const { x, y, width } = await get().browser.box(onDay(days));
			return { x: Math.round(x + width / 2), y: Math.round(y + hours * 60) };
		},
		middle: async (selector: string): Promise<Point> => {
			await get().browser.wait(has(selector));
			const { x, y, width, height } = await get().browser.box(selector);
			return { x: x + width / 2, y: y + height / 2 };
		},
		/** Presses at `from` for `rest`, long enough for a drag, and goes to `to`, the button still down. */
		pull: async (from: Point, to: Point, rest = 200) => {
			await mouse("mouseMoved", from);
			await mouse("mousePressed", from, 1);
			await wait(rest);
			for (let step = 1; step <= 5; step++)
				await mouse(
					"mouseMoved",
					{ x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 },
					1,
				);
		},
		release: (at: Point) => mouse("mouseReleased", at),
		finger: (type: "touchStart" | "touchMove" | "touchEnd", ...touchPoints: Point[]) =>
			get().browser.call("Input.dispatchTouchEvent", { type, touchPoints }),
		/** What sticks out of the pane at its sides. */
		sticksOut: () =>
			get().browser.evaluate<string[]>(
				`(() => { const pane = document.querySelector('${PANE}'); const { left, right } = pane.getBoundingClientRect(); ` +
					`return [...pane.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); ` +
					"return r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5); }).map((e) => e.outerHTML.slice(0, 120)); })()",
			),
		cardOf: async (task: TaskId) =>
			(await get().onBoard((board, ctx) => board.list({}, ctx))).find(({ id }) => id === task),
		remove: async (...tasks: TaskId[]) => {
			for (const task of tasks) await get().onBoard((board, ctx) => board.remove({ task }, ctx));
		},
	};
	return hands;
}
