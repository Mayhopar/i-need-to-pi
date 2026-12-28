// Films Pig for its README, on Pi Roam's own test server in headless Chromium: nothing is mocked but the model, whose words and
// tool calls are written here. The design is written by Pi's own `write`, checked by Pig's `check` and changed by `edit`;
// the person's part is a mouse and a keyboard.
//
// The raw frames and `film.json` go to `SHOTS_OUT` (else `/tmp/pig-film/`); `film.py` beside this file makes the GIFs and the
// pictures of them. The screens of the pictures are read from `PIG_SCREENS` (a folder with `Settings.html` and
// `Dashboard.html`, drawn by an agent from the rules).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=300000 docs/shots/pig/film.e2e.ts

import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { EDIT, icons, PRICING, WORDS } from "./designs.ts";

const OUT = process.env.SHOTS_OUT ?? "/tmp/pig-film";
const SCREENS = process.env.PIG_SCREENS ?? "/tmp/pig-try/designs";
const BUNDLE = join(import.meta.dirname, "../../..");
const VIEW = { width: 1060, height: 640, phone: false } as const;
const PANE = "[data-pig-pane]";
const PLAIN = `document.querySelector('${PANE} iframe').contentWindow`;
const BOARD = `${PLAIN}.document.querySelector('.surface iframe').contentDocument`;
const CHAT = 356;
const ME = new RegExp(userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

const check = (file: string) =>
	callAnswer("codemode", {
		code: `return await tools.forktheseguys__pig__tools__check({ file: "designs/${file}" });`,
	});

/** The chats: what the agent answers in each, in order. */
const CHATS = {
	pricing: {
		name: "Pricing page",
		script: [
			callAnswer("write", { path: "designs/Pricing.html", content: PRICING }),
			check("Pricing.html"),
			"**Pricing** is in Pig. Two plans, one button each.",
			callAnswer("edit", { path: "designs/Pricing.html", edits: [EDIT] }),
			check("Pricing.html"),
			"Pro is dark now. Undo if you don't like it.",
		],
	},
	screens: { name: "Shop app", script: ["**Settings** has three screens: Home, Order, Settings."] },
	dashboard: { name: "Dashboard", script: ["**Dashboard** is in Pig. Sales, seven days, last orders."] },
	icons: { name: "App icon", script: ["Before, after, and on white. At 16 px only the new one reads."] },
	words: {
		name: "Landing page copy",
		script: ["On one board. Change any text, I take what you leave."],
	},
} as const;

describe("Pig, filmed", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let folder: string;
	let pi: WorkspaceId;
	let home: WorkspaceId;
	const chats = {} as Record<keyof typeof CHATS, SessionId>;

	const js = <T>(code: string) => page.browser.evaluate<T>(code);
	const wait = (code: string) => page.browser.wait(code);
	const design = (name: string) => join(folder, "designs", name);
	const box = (expression: string) =>
		js<{ x: number; y: number; width: number; height: number }>(
			`(() => { const r = (${expression}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`,
		);
	/** Where a part of the design is, in the page. */
	const layer = (selector: string) =>
		js<{ x: number; y: number }>(`(() => {
			const frame = document.querySelector('${PANE} iframe').getBoundingClientRect();
			const board = ${PLAIN}.document.querySelector('.surface iframe');
			const at = board.getBoundingClientRect();
			const part = board.contentDocument.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
			const scale = at.width / board.offsetWidth;
			return { x: frame.x + at.x + (part.x + part.width / 2) * scale, y: frame.y + at.y + (part.y + part.height / 2) * scale };
		})()`);
	/** A button of plain's, in the page. */
	const tool = (selector: string) =>
		js<{ x: number; y: number }>(`(() => {
			const frame = document.querySelector('${PANE} iframe').getBoundingClientRect();
			const at = ${PLAIN}.document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
			return { x: frame.x + at.x + at.width / 2, y: frame.y + at.y + at.height / 2 };
		})()`);

	/** The page as a demo's: no names of this machine, no marks of the test. */
	const dress = () =>
		js(`(() => {
			const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let node = walk.nextNode(); node; node = walk.nextNode()) {
				const text = node.nodeValue ?? "";
				if (/faux/i.test(text) || ${ME}.test(text)) node.nodeValue = text.replace("faux-1", "Demo model").replace("Faux", "demo").replace(${ME}, "You");
			}
			return true;
		})()`);
	const picture = async (file: string) => {
		await dress();
		const { data } = (await page.browser.call("Page.captureScreenshot", {
			format: "png",
			optimizeForSpeed: true,
		})) as {
			readonly data: string;
		};
		await writeFile(join(OUT, file), Buffer.from(data, "base64"));
	};

	const film: object[] = [];
	let reel = "";
	let title = "";
	let at = { x: 600, y: 520 };
	let shown = true;
	/** One frame, shown for `ms`. */
	const take = async (ms: number, press = false) => {
		const file = `${reel}-${String(film.length).padStart(4, "0")}.png`;
		await picture(file);
		film.push({ reel, file, ms, title, x: at.x, y: at.y, press, pointer: shown });
	};
	/** What moves by itself, for `ms`, a frame each `step`: time runs ten times slower for it meanwhile. */
	const roll = async (ms: number, step = 70, start: () => Promise<unknown> = async () => {}) => {
		await page.browser.call("Animation.enable");
		await page.browser.call("Animation.setPlaybackRate", { playbackRate: 0.1 });
		await start();
		const began = Date.now();
		for (let time = 0; time < ms; time += step) {
			await pause(Math.max(0, began + time * 10 - Date.now()));
			await take(step);
		}
		await page.browser.call("Animation.setPlaybackRate", { playbackRate: 1 });
	};
	const glide = async (to: { x: number; y: number }, ms = 420) => {
		shown = true;
		const from = at;
		const steps = Math.max(2, Math.round(ms / 60));
		for (let step = 1; step <= steps; step++) {
			const part = step / steps;
			const eased = part * part * (3 - 2 * part);
			at = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
			await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
			await take(60);
		}
	};
	const press = async (count = 1, modifiers = 0) => {
		for (let click = 1; click <= count; click++) {
			await take(90, true);
			for (const type of ["mousePressed", "mouseReleased"])
				await page.browser.call("Input.dispatchMouseEvent", {
					type,
					...at,
					button: "left",
					clickCount: click,
					modifiers,
				});
		}
	};
	const type = async (text: string, step: number, ms = 60) => {
		for (let from = 0; from < text.length; from += step) {
			await page.browser.call("Input.insertText", { text: text.slice(from, from + step) });
			await take(ms);
		}
	};
	const enter = async () => {
		for (const each of ["rawKeyDown", "char", "keyUp"])
			await page.browser.call("Input.dispatchKeyEvent", {
				type: each,
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
				...(each === "char" ? { text: "\r" } : {}),
			});
	};
	const COMPOSER = `document.querySelector('[role="textbox"][aria-label="Message"]')`;
	const said = (text: string) =>
		`document.querySelector('[data-coding-session]')?.innerText.includes(${JSON.stringify(text)}) === true`;
	/** Says `text` in the chat and waits for the answer; `slow`: filmed. */
	const ask = async (text: string, answer: string) => {
		await js(`${COMPOSER}.focus()`);
		await page.browser.call("Input.insertText", { text });
		await enter();
		await wait(said(answer));
	};
	const chatAt = async (chat: keyof typeof CHATS, piece = "") => {
		await page.open(`/w/${pi}/${home}/${chats[chat]}/-/~side/forktheseguys.pig.pane${piece}?app=pi.coding.app`);
		await wait(`document.querySelector('${PANE}') !== null && document.activeElement === ${COMPOSER}`);
	};
	/** The sidebar folded away, and the chat as narrow as it reads well: the room is Pig's. */
	const settle = async () => {
		if (await js(`document.querySelector('[data-frame-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true'`)) {
			await page.browser.click("[data-frame-sidebar-toggle]");
			await pause(500);
		}
		await js(`(() => {
			const edge = [...document.querySelectorAll('[data-pane-divider]')].find((e) => e.getBoundingClientRect().height > 200);
			edge.setAttribute('data-film-divider', '');
		})()`);
		const { x } = await box("document.querySelector('[data-film-divider]')");
		if (Math.abs(x - CHAT) > 4) await page.browser.drag("[data-film-divider]", CHAT, 380);
		await pause(400);
	};

	before(async () => {
		await rm(OUT, { recursive: true, force: true });
		await mkdir(OUT, { recursive: true });
		folder = await realpath(await mkdtemp(join(tmpdir(), "webshop-")));
		page = await openPage(
			{
				plugins: [...["facelift", "framelift", "pig"].map((name) => join(BUNDLE, name)), TEST_MODEL_PROVIDER],
				as: owner,
				viewport: VIEW,
				colorScheme: "dark",
			},
			context,
		);
		await page.browser.call("Emulation.setDeviceMetricsOverride", {
			width: VIEW.width,
			height: VIEW.height,
			deviceScaleFactor: 2,
			mobile: false,
		});
		await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			pi = await things.pi({}, ctx);
			home = (
				await makeWorkspace(
					things,
					Project,
					{ workspace: pi, name: "Webshop", input: { folder: ids.folder(folder) }, by },
					ctx,
				)
			).workspace;
			for (const [key, { name, script }] of Object.entries(CHATS)) {
				const provider = await testModelProvider(
					page.server,
					{ workspace: home, by: page.as, script: [...script] },
					context,
				);
				const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
				const made = await makeWorkspace(things, SessionWorkspace, { workspace: home, name, input, by }, ctx);
				chats[key as keyof typeof CHATS] = sessionOf(made.workspace);
			}
		}, context);
	});
	after(async () => {
		await writeFile(join(OUT, "film.json"), JSON.stringify({ width: VIEW.width, height: VIEW.height, frames: film }));
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("from a sentence to a screen, and back and forth", async () => {
		await chatAt("pricing");
		await settle();
		await wait(`document.querySelectorAll('${PANE} img').length === 2`);
		reel = "draw";
		title = "Ask";
		shown = false;
		await pause(1600);
		await take(700);
		await js(`${COMPOSER}.focus()`);
		await type("Draw a pricing page in Pig", 2);
		await take(350);
		await enter();
		title = "It draws";
		await pause(60);
		await take(300);
		// The design comes into the list by itself, and lights up.
		await wait(`document.querySelector('${PANE} [data-pig-fresh], ${PANE} [data-pig-design]') !== null`);
		await roll(1700, 80, () =>
			js(
				`document.querySelectorAll('${PANE} li, ${PANE} [data-pig-design]').forEach((e) => { e.style.animation = "none"; e.offsetWidth; e.style.animation = ""; })`,
			),
		);
		await wait(said("Two plans, one button each."));
		await pause(300);
		await take(900);
		const row = await box(`document.querySelector('${PANE} [data-pig-design]')`);
		at = { x: 820, y: 360 };
		await glide({ x: row.x + 60, y: row.y + row.height / 2 });
		await press();
		title = "You change it";
		await wait(`document.querySelector('[data-pig-open]') !== null`);
		await pause(500);
		await js(`${PLAIN}.document.querySelector("[data-action=fit]").click()`);
		await pause(200);
		await take(900);
		await glide(await layer("[title=Pro] [title=Price]"), 540);
		// Straight to the layer under the pointer, however deep, and into its words.
		await press(1, 4);
		await pause(150);
		await take(350);
		await enter();
		await wait(`${BOARD}.querySelector('[contenteditable]') !== null`);
		await js(
			`(() => { const d = ${BOARD}; const s = d.getSelection(); s.selectAllChildren(d.querySelector('[contenteditable]')); })()`,
		);
		await take(450);
		await page.browser.call("Input.insertText", { text: "€" });
		await take(110);
		await type("15", 1, 130);
		await take(350);
		await enter();
		await pause(200);
		await take(1100);

		reel = "together";
		title = "You both have it open";
		shown = false;
		await take(900);
		await js(`${COMPOSER}.focus()`);
		title = "Ask again";
		await type("Make Pro stand out", 2);
		await take(300);
		await page.browser.call("Animation.enable");
		await page.browser.call("Animation.setPlaybackRate", { playbackRate: 0.1 });
		await enter();
		title = "It lands on your canvas";
		await wait(`document.querySelector('[data-pig-landed]') !== null`);
		for (let time = 0; time < 1200; time += 80) {
			await take(80);
			await pause(620);
		}
		await page.browser.call("Animation.setPlaybackRate", { playbackRate: 1 });
		await wait(said("Undo if you don't like it."));
		await pause(300);
		await take(1300);
		title = "Undo takes it back";
		at = { x: 700, y: 470 };
		await glide(await tool("[data-action=undo]"), 540);
		await press();
		await pause(200);
		await take(1000);
		title = "Redo, too";
		await glide(await tool("[data-action=redo]"), 180);
		await press();
		await pause(200);
		await take(1500);
	});

	it("the use cases", async () => {
		await mkdir(join(folder, "designs"), { recursive: true });
		for (const name of ["Settings.html", "Dashboard.html"]) await copyFile(join(SCREENS, name), design(name));
		const read = async (path: string) => (await readFile(join(BUNDLE, path))).toString("base64");
		await writeFile(
			design("Icon.html"),
			icons(await read("pig/assets/pig.webp"), await read("docs/shots/pig/icon.webp")),
		);
		await writeFile(design("Words.html"), WORDS);
		const shots = [
			[
				"screens",
				"Settings.html",
				"Draw three phone screens in Pig: home, one order, settings.",
				"Home, Order, Settings.",
			],
			["dashboard", "Dashboard.html", "And the dashboard, for the desktop.", "last orders."],
			["icons", "Icon.html", "Show me the icon at real sizes in Pig, dark and white.", "only the new one reads."],
			["words", "Words.html", "Assemble the copy in Pig for me to review.", "I take what you leave."],
		] as const;
		for (const [chat, file, text, answer] of shots) {
			await chatAt(chat, `/${file}`);
			await settle();
			await ask(text, answer);
			await wait(`document.querySelector('[data-pig-open]') !== null`);
			await pause(500);
			await js(`${PLAIN}.document.querySelector("[data-action=fit]").click()`);
			if (chat === "words") {
				const words = await layer("[title='Headline, B'] [title=Words]");
				for (const kind of ["mousePressed", "mouseReleased"])
					await page.browser.call("Input.dispatchMouseEvent", {
						type: kind,
						...words,
						button: "left",
						clickCount: 1,
						modifiers: 4,
					});
				await pause(150);
				await enter();
				await wait(`${BOARD}.querySelector('[contenteditable]') !== null`);
				await page.browser.call("Input.insertText", { text: ", at last" });
			}
			await pause(500);
			if (
				chat === "icons" &&
				(await js(`${PLAIN}.document.querySelector("[data-action=zoom]").textContent.trim()`)) !== "100%"
			)
				throw new Error("the icons aren't shown at their real size");
			await picture(`use-${chat}.png`);
		}
	});
});
