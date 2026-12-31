// The panel in a real page: Pi Roam's own test server and headless Chromium, a chat in a project of four files that a server
// on this computer shows, a person with a mouse and a keyboard, and the chat's agent.
//
// It needs a Chromium for the page (`CHROMIUM_BIN`); the panel's own is the plugin's (`test/kit.ts`). The pictures go to
// `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`). `BROWSER_LOOKS=dark` runs one look.
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 browser/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	ROOT_CONVERSATION,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { Browser } from "../own.ts";
import { PLAYWRIGHT } from "../playwright.ts";
import type { BrowserState, Command, Reply } from "../protocol.ts";
import { givePlaywright, localServer, playwrightFolder, serverErrors, still } from "../test/kit.ts";

/** The bundle's plugins: its list of apps is Framelift's, and the panel stands in its look. */
const BUNDLE = ["facelift", "framelift", "tasks", "graph", "pig", "browser"].map((name) =>
	join(import.meta.dirname, "../..", name),
);
const PANE = "[data-browser-pane]";
/** The panel's name, as Framelift's pins have it. */
const PART = "forktheseguys.browser.pane";
const SCREEN = `${PANE} [data-browser-screen]`;
const FOOT = `${PANE} [data-browser-foot]`;
const ADDRESS = `${PANE} [data-browser-address]`;

/** The project: a page, its script, its style and its data. */
const FILES = {
	"index.html": `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>
<link rel="stylesheet" href="style.css"></head><body>
<h1 id="hero">Good chairs</h1><p id="offer"></p>
<canvas id="paint" width="240" height="120"></canvas><p id="said">Nothing painted</p>
<input id="name" aria-label="Name"><p><input id="file" type="file"></p>
<p><a id="report" href="/report.txt" download>Report</a> <a id="two" href="/two">Two</a></p>
<div style="height:3000px"></div><script src="app.js"></script></body></html>`,
	"app.js": `const canvas = document.querySelector("#paint");
const paint = canvas.getContext("2d");
const fill = (color) => { paint.fillStyle = color; paint.fillRect(0, 0, 240, 120); };
fill("rgb(200, 80, 40)");
canvas.addEventListener("click", () => { fill("rgb(40, 90, 200)"); document.querySelector("#said").textContent = "Painted blue"; });
window.presses = []; window.moves = []; window.keys = [];
addEventListener("mousedown", (e) => presses.push([e.clientX, e.clientY]));
addEventListener("mousemove", (e) => moves.push([e.clientX, e.clientY, e.buttons]));
addEventListener("keydown", (e) => keys.push(e.key));
fetch("offer.json").then((r) => r.json()).then(({ text }) => { document.querySelector("#offer").textContent = text; });
console.log("the shop is open"); console.error("no more oak"); `,
	"style.css": `body { margin: 24px; font: 16px system-ui; background: rgb(250, 246, 238); color: rgb(40, 34, 28); }
h1 { margin: 0; color: rgb(120, 50, 20); } canvas { display: block; border-radius: 8px; }`,
	"offer.json": `{ "text": "Two for one this week" }`,
};
const TYPES: Record<string, string> = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
};

/**
 * Lets a test hold one answer of the server back in the panel's page: the next one with `lateAnswer.has` in it comes only
 * with `lateAnswer.give()`, after answers to what was asked later.
 */
const LATE_ANSWERS = `window.lateAnswer = {};
window.WebSocket = class extends WebSocket {
	constructor(...all) {
		super(...all);
		this.addEventListener("message", (event) => {
			const { has } = lateAnswer;
			if (!has || !(event.data instanceof ArrayBuffer) || !new TextDecoder().decode(event.data).includes(has)) return;
			event.stopImmediatePropagation();
			lateAnswer = { give: () => this.dispatchEvent(new MessageEvent("message", { data: event.data })) };
		});
	}
};`;

const LOOKS = (["dark", "light"] as const).filter((look) => (process.env.BROWSER_LOOKS ?? look).includes(look));

/** The install case has a `fetch` of its own, which is the whole process's: one look after the other. */
let installing = Promise.resolve();

/** The tests' own Playwright, fetched once and before that `fetch` is another. */
let playwright: Promise<string> | undefined;
const ready = () => {
	playwright ??= playwrightFolder();
	return playwright;
};

/** What the cases are about. Those of a part build on each other, those of two parts do not. */
const PARTS = ["panel", "comments"] as const;
type Part = (typeof PARTS)[number];

/** One part's cases in one look, in their order, on a server and a page of their own. */
function look(colorScheme: (typeof LOOKS)[number], part: Part) {
	describe(`Browser beside a chat (${colorScheme}, ${part})`, { skip: BROWSER_SKIP, concurrency: 1 }, () => {
		const only = (which: Part) => (name: string, run: () => Promise<void>) => {
			if (which === part) it(name, run);
		};
		const [panel, comments] = [only("panel"), only("comments")];
		let page: OpenedPage;
		let folder: string;
		let chat: string;
		let session: SessionId;
		let site: Server;
		let url: string;
		/** How often the page asked the server to do something. */
		let hits = 0;
		/** The slow addresses the server was asked for: `/never` gets no answer, `/held` one after `release()`. */
		const asked: string[] = [];
		let release = () => {};
		const shot = (name: string) => page.browser.screenshot(join(SHOTS, `browser-${name}-${colorScheme}.png`));

		async function run(who: "agent" | "owner", command: Command): Promise<Reply> {
			const principal = who === "agent" ? ({ kind: "worker", session } as const) : page.as;
			const client = await page.server.client(principal, context);
			return client.root(async (ctx) => {
				const browser = await ctx.get(Browser, { session });
				return JSON.parse(await browser.run({ conversation: ROOT_CONVERSATION, command }, ctx));
			}, context);
		}
		/** Asks the shown page itself; the owner's asking takes over, or changes nothing where they did before. */
		const inPage = async <T>(script: string, who: "agent" | "owner" = "agent") =>
			(await run(who, { action: "evaluate", script })).result as T;
		/** Waits for what the shown page answers. */
		const until = async (script: string, wanted: unknown, who: "agent" | "owner" = "agent") => {
			let found: unknown;
			for (let turn = 0; turn < 100; turn++) {
				found = await inPage(script, who);
				if (JSON.stringify(found) === JSON.stringify(wanted)) return;
				await sleep(50);
			}
			assert.deepEqual(found, wanted, script);
		};
		const shown = (state: string) =>
			page.browser.wait(`document.querySelector('${PANE}')?.dataset.browserState === "${state}"`);
		const control = (who: "idle" | "agent" | "human") =>
			page.browser.wait(`document.querySelector('${FOOT}')?.dataset.browserFoot === "${who}"`);
		const handBack = async () => {
			await page.browser.click(`${PANE} [data-browser-hand-back]`);
			await control("idle");
		};
		/** Waits until the page has the size of its room, and its picture too. */
		const fitted = () =>
			page.browser.wait(`(() => {
				const screen = document.querySelector('${SCREEN}');
				const image = screen?.querySelector("img");
				if (!image?.complete || !image.naturalWidth) return false;
				const room = screen.parentElement.getBoundingClientRect();
				const box = screen.getBoundingClientRect();
				const ratio = image.naturalWidth / box.width;
				return Math.abs(room.width - box.width) < 1 && Math.abs(room.height - box.height) < 1 &&
					(Math.abs(ratio - 1) < 0.01 || Math.abs(ratio - 2) < 0.01);
			})()`);
		const mouse = (type: string, x: number, y: number, more: object = {}) =>
			page.browser.call("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				button: type === "mouseMoved" ? "none" : "left",
				buttons: type === "mousePressed" ? 1 : 0,
				clickCount: 1,
				...more,
			});
		/** Where in the window a point of the shown page is, `size` its viewport. */
		const at = async (x: number, y: number, size: { width: number; height: number }) => {
			const box = await page.browser.box(SCREEN);
			return [box.x + ((x + 0.5) * box.width) / size.width, box.y + ((y + 0.5) * box.height) / size.height] as const;
		};
		const press = async (x: number, y: number, size: { width: number; height: number }) => {
			const point = await at(x, y, size);
			await mouse("mousePressed", ...point);
			await mouse("mouseReleased", ...point);
		};
		const key = async (name: string, text?: string) => {
			await page.browser.call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: name, text });
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: name });
		};
		const viewport = (who: "agent" | "owner" = "agent") =>
			inPage<{ width: number; height: number }>("({ width: innerWidth, height: innerHeight })", who);
		/** ">>" leads into a component's shadow root. */
		const middleOf = (selector: string, who: "agent" | "owner" = "agent") =>
			inPage<[number, number]>(
				`(() => {
				const r = document.querySelector("${selector.split(" >> ").join('").shadowRoot.querySelector("')}").getBoundingClientRect();
				return [Math.floor(r.x + r.width / 2), Math.floor(r.y + r.height / 2)];
			})()`,
				who,
			);
		/** What of the panel is cut off at its sides, or stands on another row than its neighbours. */
		const clipped = () =>
			page.browser.evaluate<string[]>(`(() => {
				const pane = document.querySelector('${PANE}').getBoundingClientRect();
				const bad = [];
				for (const e of document.querySelectorAll('${PANE} :is(button, input, [data-browser-foot] output)')) {
					if (e.closest("nav") || !e.checkVisibility()) continue;
					const r = e.getBoundingClientRect();
					if (r.left < pane.left || r.right > pane.right || r.bottom > innerHeight) bad.push(e.outerHTML.slice(0, 160));
					if (e.tagName !== "INPUT" && e.scrollWidth > e.clientWidth + 1) bad.push("cut: " + e.outerHTML.slice(0, 160));
				}
				const middles = [...document.querySelectorAll('${PANE} [data-browser-bar] > *')]
					.filter((e) => e.checkVisibility())
					.map((e) => e.getBoundingClientRect())
					.map((r) => r.y + r.height / 2);
				const drawer = document.querySelector('${PANE} section')?.offsetHeight ?? 0;
				if (drawer > pane.height * 0.4 + 1) bad.push("a drawer of " + drawer);
				if (Math.max(...middles) - Math.min(...middles) > 2) bad.push("two rows");
				return bad;
			})()`);
		const drawer = async (which: "tools" | "files") => {
			await page.browser.click(`${PANE} [data-browser-more]`);
			await page.browser.click(`[data-browser-menu-item=${which}]`);
			await page.browser.wait(`document.querySelector('${PANE} [data-browser-${which}]') !== null`);
		};
		/** Waits until the developer tools show it. */
		const output = (has: string) =>
			page.browser.wait(
				`document.querySelector('${PANE} [data-browser-output]')?.textContent.includes(${JSON.stringify(has)})`,
			);
		const size = async (which: string) => {
			if (!(await page.browser.evaluate(`document.querySelector("[data-browser-sizes]") !== null`)))
				await page.browser.click(`${PANE} [data-browser-size]`);
			await page.browser.click(`[data-browser-size-of=${which}]`);
			await page.browser.wait(
				`document.querySelector('[data-browser-size-of=${which}]').getAttribute("aria-pressed") === "true"`,
			);
		};
		const closeSizes = async () => {
			await page.browser.escape();
			await page.browser.wait(`document.querySelector("[data-browser-sizes]") === null`);
		};

		/** Waits until the address field reads `wanted`; says what it reads instead. */
		const addressReads = async (wanted: string) => {
			const read = () => page.browser.evaluate<string>(`document.querySelector('${ADDRESS}')?.value ?? "none"`);
			for (let turn = 0; turn < 60 && (await read()) !== wanted; turn++) await sleep(50);
			// It stays, also with the server's next answers.
			await sleep(300);
			assert.equal(await read(), wanted);
		};
		/** The narrowest panel with one tab, the shop's, and nobody in control. */
		const narrowShop = async () => {
			await page.browser.size({ width: 1100, height: 800, phone: false });
			// A case that failed while commenting takes no other with it.
			await page.browser.evaluate(
				`document.querySelector('${PANE} [data-browser-comment][aria-pressed=true]')?.click()`,
			);
			await run("owner", { action: "navigate", url: `http://${url}/` });
			const { tabs, active } = (await run("owner", { action: "state" })).state ?? assert.fail("no state");
			for (const { id } of tabs) if (id !== active) await run("owner", { action: "close", tab: id });
			await run("owner", { action: "resume" });
			await page.browser.evaluate(`document.activeElement?.blur()`);
			await shown("page");
			await fitted();
			await control("idle");
			// Not the page before: once the next address came, it would take the selection from a field pressed too soon.
			await addressReads(url);
			assert.ok((await page.browser.box(PANE)).width < 330);
		};
		/** The failure the panel tells, once it does; none of its words may be cut off or lie outside the panel. */
		const failure = async (says: RegExp) => {
			const error = `document.querySelector('${PANE} [data-browser-error]')`;
			await page.browser.wait(`${error} !== null`);
			assert.match(await page.browser.text(`${PANE} [data-browser-error]`), says);
			const cut = await page.browser.evaluate<string>(`(() => {
				const e = ${error};
				const words = document.createRange();
				words.selectNodeContents(e);
				const [text, box, pane] = [words, e, document.querySelector('${PANE}')].map((of) => of.getBoundingClientRect());
				const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
				return inside(text, box) && inside(box, pane) ? "" : Math.round(text.width) + " px of words in " + Math.round(box.width);
			})()`);
			assert.equal(cut, "");
		};
		/** Types over what the address field has, once a press selected it. */
		const typeOver = async (text: string) => {
			await page.browser.click(ADDRESS);
			await page.browser.wait(`(() => { const f = document.activeElement; return f?.matches('${ADDRESS}') &&
				f.selectionStart === 0 && f.selectionEnd === f.value.length; })()`);
			await page.browser.call("Input.insertText", { text });
		};
		const typeAddress = async (text: string) => {
			await typeOver(text);
			await page.browser.enter();
		};

		/** Opens a slow address over the shop, and waits until it is under way. */
		const startLoading = async (path: "/never" | "/held", fresh = true) => {
			if (fresh) await narrowShop();
			asked.length = 0;
			await typeAddress(`${url}${path}`);
			for (let turn = 0; turn < 100 && asked.length === 0; turn++) await sleep(50);
			assert.deepEqual(asked, [path]);
			await control("human");
		};
		/** Waits for something that has to come at once, and says how long it took if it did not. */
		const atOnce = async (what: string, there: () => Promise<boolean>) => {
			const start = performance.now();
			while (performance.now() - start < 60_000 && !(await there())) await sleep(50);
			const took = Math.round(performance.now() - start);
			assert.ok(took < 3000, `${what} after ${took} ms`);
		};
		const titled = async (title: string) =>
			(await run("owner", { action: "state" })).state?.tabs.some((tab) => tab.title === title) ?? false;

		before(async () => {
			await mkdir(SHOTS, { recursive: true });
			folder = await realpath(await mkdtemp(join(tmpdir(), "browser-pane-")));
			for (const [name, text] of Object.entries(FILES)) await writeFile(join(folder, name), text);
			site = createServer(async (request, response) => {
				const path = new URL(request.url ?? "/", "http://localhost").pathname;
				if (path === "/hit") {
					hits++;
					response.end("ok");
				} else if (path === "/two") {
					response.setHeader("content-type", "text/html");
					response.end(`<!doctype html><title>Second page</title><h1 id="second">Two</h1>
						<script>console.log("only stools here")</script>`);
				} else if (path === "/frame") {
					response.setHeader("content-type", "text/html");
					response.end(`<!doctype html><title>Frame</title><style>button { display: block; width: 90px; height: 40px }</style>
						<body style="margin:0"><button>Cancel</button><button>Buy</button><div style="height:2000px"></div>`);
				} else if (path === "/never") {
					asked.push(path);
				} else if (path === "/shown") {
					asked.push(path);
					response.end("ok");
				} else if (path === "/held") {
					asked.push(path);
					await new Promise<void>((done) => {
						release = done;
					});
					response.setHeader("content-type", "text/html");
					response.end(`<!doctype html><title>Held page</title><button style="position:fixed;inset:0;width:100%"
						onmousedown="fetch('/hit')" onmouseup="fetch('/hit')">Buy</button>`);
				} else if (path === "/loop") {
					response.writeHead(302, { location: path });
					response.end();
				} else if (path === "/report.txt") {
					response.setHeader("content-disposition", "attachment; filename=report.txt");
					response.end("All sold.");
				} else {
					const name = path === "/" ? "index.html" : path.slice(1);
					const text = await readFile(join(folder, name)).catch(() => undefined);
					response.writeHead(text ? 200 : 404, { "content-type": TYPES[extname(name)] ?? "text/plain" });
					response.end(text);
				}
			});
			await new Promise<void>((done) => site.listen(0, "localhost", done));
			const address = site.address();
			assert(address && typeof address !== "string");
			url = `localhost:${address.port}`;
			page = await openPage(
				{
					...localServer,
					plugins: [...BUNDLE, TEST_MODEL_PROVIDER],
					as: owner,
					viewport: { width: 1600, height: 960, phone: false },
					colorScheme,
					ownServer: "Chromium and its tabs belong to the server's memory",
				},
				context,
			);
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE_ANSWERS });
			chat = await page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				const pi = await things.pi({}, ctx);
				const project = await makeWorkspace(
					things,
					Project,
					{ workspace: pi, name: "Shop", input: { folder: ids.folder(folder) }, by },
					ctx,
				);
				const provider = await testModelProvider(
					page.server,
					{ workspace: project.workspace, by: page.as, script: Array(8).fill("Here.") },
					context,
				);
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: project.workspace,
						name: "Shop front",
						input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by,
					},
					ctx,
				);
				session = sessionOf(made.workspace);
				return `/w/${pi}/${project.workspace}/${made.workspace}`;
			}, context);
			await ready();
			if (part === "panel") return;
			// The first part comes to an open page by hand; the others begin with one.
			await givePlaywright(join(page.server.dataDir, "forktheseguys.browser"));
			await page.open(`${chat}/-/~side/${PART}?app=pi.coding.app`);
			await shown("blank");
			await run("owner", { action: "new", url: `http://${url}/` });
			await shown("page");
			// A comment goes to the chat only once that is there too.
			await page.browser.wait(
				`document.querySelector('[aria-label="Conversation"]')?.innerText.includes("Start of conversation") &&
					document.querySelector('[aria-label="Message"]') !== null`,
			);
		});
		after(async () => {
			try {
				await page?.close(context);
			} finally {
				site?.closeAllConnections();
				site?.close();
				await rm(folder, { recursive: true, force: true });
			}
		});

		panel("stands among the apps, can be pinned, and opens", async () => {
			const { browser } = page;
			await page.open(`${chat}?app=pi.coding.app`);
			await browser.click("[data-frame-panel-toggle]");
			const item = `[...document.querySelectorAll('[data-frame-apps] *')].filter((e) => e.textContent.trim() === "Browser").at(-1)`;
			await browser.wait(`${item} !== undefined`);
			const order = await browser.evaluate<string>(`document.querySelector('[data-frame-apps]').textContent`);
			assert.match(order, /Tasks.*Browser.*Agent Graph.*Pig/s);
			await browser.evaluate(`${item}.setAttribute("data-test-browser", "")`);
			assert.equal(await browser.evaluate(`${item}.closest("button").querySelector("svg path") !== null`), true);
			await shot("apps");
			const pin = `[data-frame-pin="${PART}"]`;
			await browser.click(pin);
			await browser.wait(`document.querySelector('[data-frame-pinned="${PART}"] svg') !== null`);
			await browser.click(pin);
			await browser.wait(`document.querySelector("[data-frame-pinned]") === null`);
			await browser.click("[data-test-browser]");
			// Nothing of Playwright is here yet, so it asks for it, and goes on by itself once it came.
			await shown("missing");
			assert.match(await browser.text(PANE), /about 200 MB.*Install/s);
			await still(page.browser);
			await shot("missing");
			// The tests' own Playwright is there before the registry is this computer, which has only a wrong file to give.
			await ready();
			const requests: ServerResponse[] = [];
			const registry = createServer((_, response) => requests.push(response));
			await new Promise<void>((done) => registry.listen(0, "localhost", done));
			const address = registry.address();
			assert(address && typeof address !== "string");
			const turn = installing;
			let done = () => {};
			installing = new Promise((next) => {
				done = next;
			});
			await turn;
			const { fetch } = globalThis;
			globalThis.fetch = (input, init) =>
				fetch(input === PLAYWRIGHT.url ? `http://localhost:${address.port}` : input, init);
			const requested = async (times: number) => {
				for (let turn = 0; turn < 300 && requests.length < times; turn++) await sleep(50);
				assert.equal(requests.length, times, "a press asks for the package once");
				await shown("downloading");
				assert.match(await browser.text(PANE), /Getting Chromium.*keep chatting/s);
				return requests[times - 1] ?? assert.fail("no request");
			};
			try {
				await sleep(500);
				assert.equal(requests.length, 0, "nothing is fetched before the press");
				await browser.click(`${PANE} [data-browser-install]`);
				const first = await requested(1);
				await still(page.browser);
				await shot("downloading");
				first.end("something else");
				await shown("failed");
				assert.match(await browser.text(PANE), /nothing was installed/);
				await browser.click(`${PANE} [data-browser-again]`);
				const second = await requested(2);
				await givePlaywright(join(page.server.dataDir, "forktheseguys.browser"));
				second.end("something else");
				await shown("blank");
			} finally {
				globalThis.fetch = fetch;
				done();
				registry.closeAllConnections();
				registry.close();
			}
			await still(page.browser);
			await shot("blank");
		});

		panel("runs a project of several files, and a click in the panel changes the page", async () => {
			const { browser } = page;
			await browser.type(ADDRESS, url);
			await browser.enter();
			await shown("page");
			await fitted();
			await control("human");
			assert.equal(await browser.evaluate(`document.querySelector('${ADDRESS}').value`), url);
			await sleep(600);
			await shot("control");
			await handBack();
			await until(`document.querySelector("#offer").textContent`, "Two for one this week");
			assert.equal(await inPage(`getComputedStyle(document.querySelector("h1")).color`), "rgb(120, 50, 20)");
			const color = `[...document.querySelector("#paint").getContext("2d").getImageData(9, 9, 1, 1).data].slice(0, 3)`;
			assert.deepEqual(await inPage(color), [200, 80, 40]);
			const spot = await middleOf("#paint");
			await press(...spot, await viewport());
			await control("human");
			await until(`document.querySelector("#said").textContent`, "Painted blue", "owner");
			await handBack();
			assert.deepEqual(await inPage(color), [40, 90, 200]);
			assert.match(String((await run("agent", { action: "read" })).result), /Painted blue/);
			// Edge to edge: nothing between the page and the panel's sides.
			await browser.wait(`document.querySelector('[aria-label="Message"]') !== null`);
			assert.ok(
				await browser.evaluate(`(() => {
					const r = document.querySelector('${SCREEN}').getBoundingClientRect();
					const area = document.querySelector("[data-frame]") ?? document.body;
					const message = document.querySelector('[aria-label="Message"]').getBoundingClientRect();
					return r.left - message.right < 40 && area.getBoundingClientRect().right - r.right < 12;
				})()`),
			);
			await sleep(600);
			await shot("page");
		});

		panel("shows tabs only when there are two", async () => {
			const { browser } = page;
			const tabs = `document.querySelectorAll('${PANE} [data-browser-tab]')`;
			assert.equal(await browser.evaluate(`${tabs}.length`), 0);
			await browser.click(`${PANE} [data-browser-new]`);
			await browser.wait(`${tabs}.length === 2`);
			await shown("blank");
			await shot("new-tab");
			await browser.type(ADDRESS, `${url}/offer.json`);
			await browser.enter();
			await shown("page");
			await fitted();
			await shot("tabs");
			assert.equal(await browser.evaluate(`${tabs}[0].getBoundingClientRect().height`), 28);
			await browser.click(`${PANE} [data-browser-tab] button`);
			await browser.wait(`document.querySelector('${ADDRESS}')?.value === "${url}"`);
			await browser.click(`${PANE} [data-browser-tab]:nth-of-type(2) button:last-of-type`);
			await browser.wait(`${tabs}.length === 0`);
			await shown("page");
			await fitted();
			await handBack();
		});

		panel("taking over blocks the agent, and handing back lets it in", async () => {
			const height = () =>
				page.browser.evaluate<number>(`document.querySelector('${FOOT}').getBoundingClientRect().height`);
			const before = await height();
			const spot = await middleOf("#hero");
			await press(...spot, await viewport());
			await control("human");
			assert.equal(await height(), before);
			const hit = { action: "evaluate", script: `fetch("/hit").then((r) => r.text())` } as const;
			await assert.rejects(run("agent", hit), /human control/);
			assert.equal(hits, 0);
			await handBack();
			await run("agent", hit);
			assert.equal(hits, 1);
			// While it works, the foot says so, as high as before.
			const slow = run("agent", { action: "evaluate", script: "new Promise((done) => setTimeout(done, 1200))" });
			await control("agent");
			assert.equal(await height(), before);
			await shot("agent");
			await slow;
			await control("idle");
		});

		panel("reading the address does not take over", async () => {
			const { browser } = page;
			await browser.click(ADDRESS);
			await browser.wait(
				`(() => { const f = document.querySelector('${ADDRESS}'); return document.activeElement === f &&
					f.value === "http://${url}/" && f.selectionStart === 0 && f.selectionEnd === f.value.length; })()`,
			);
			await browser.escape();
			await browser.wait(`document.querySelector('${ADDRESS}').value === "${url}"`);
			await inPage("moves.length = 0");
			for (const [x, y] of [
				[60, 60],
				[90, 120],
			] as const)
				await mouse("mouseMoved", ...(await at(x, y, await viewport())));
			await browser.click(`${PANE} [data-browser-more]`);
			await browser.wait(`document.querySelector("[data-browser-menu]") !== null`);
			await browser.escape();
			await browser.wait(`document.querySelector("[data-browser-menu]") === null`);
			await browser.click(`${PANE} [data-browser-size]`);
			await browser.wait(`document.querySelector("[data-browser-sizes]") !== null`);
			await still(page.browser);
			await shot("size");
			await closeSizes();
			await drawer("tools");
			await browser.click(`${PANE} [data-browser-drawer-close]`);
			await sleep(300);
			// Had it taken over, it would not get idle by itself.
			await control("idle");
			assert.equal((await run("agent", { action: "read" })).result !== undefined, true);
			// The page doesn't even hear of a pointer that only passes by.
			assert.deepEqual(await inPage("moves"), []);
		});

		panel("scales presses, keys and scrolls to the page", async () => {
			const { browser } = page;
			for (const which of ["desktop", "fit"]) {
				await size(which);
				await closeSizes();
				if (which === "fit") await fitted();
				else await browser.wait(`document.querySelector('${SCREEN}[data-fixed] img')?.complete === true`);
				await until("scrollY", 0, "owner");
				await inPage("presses.length = keys.length = 0; document.querySelector('#name').value = ''", "owner");
				await handBack();
				const now = await viewport();
				if (which === "desktop") {
					assert.deepEqual(now, { width: 1280, height: 800 });
					assert.ok((await browser.box(SCREEN)).width < 1100, "drawn smaller than it is");
				}
				const near = [Math.floor(now.width * 0.7), Math.floor(now.height * 0.9)] as const;
				const field = await middleOf("#name");
				await press(...near, now);
				await press(...field, now);
				await until("presses", [[...near], [...field]], "owner");
				await key("H", "H");
				await key("i", "i");
				await key("Backspace");
				await browser.evaluate(`(() => {
					const clipboardData = new DataTransfer();
					clipboardData.setData("text/plain", "ello");
					document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
				})()`);
				await until("document.querySelector('#name').value", "Hello", "owner");
				await key("Enter");
				await until("keys", ["H", "i", "Backspace", ..."ello", "Enter"], "owner");
				// In control, the page gets the pointer's way too: its menus open, things can be dragged.
				const [a, b, c] = [0.5, 0.6, 0.7].map((part) => [near[0] - 40, Math.floor(now.height * part)] as const);
				assert(a && b && c);
				await inPage("moves.length = 0", "owner");
				await mouse("mouseMoved", ...(await at(...a, now)));
				await until("moves", [[...a, 0]], "owner");
				await mouse("mousePressed", ...(await at(...a, now)));
				await mouse("mouseMoved", ...(await at(...b, now)), { buttons: 1 });
				await until("moves.at(-1)", [...b, 1], "owner");
				await mouse("mouseReleased", ...(await at(...c, now)));
				await until("moves.at(-1)", [...c, 1], "owner");
				// Several while one command is on its way become one, the last.
				await inPage("moves.length = 0", "owner");
				const way = await Promise.all([a, b, c, b].map((point) => at(...point, now)));
				await browser.evaluate(`(() => {
					const screen = document.querySelector('${SCREEN}');
					for (const [clientX, clientY] of ${JSON.stringify(way)})
						screen.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY, bubbles: true }));
				})()`);
				await until("moves", [[...b, 0]], "owner");
				const [x, y] = await at(100, 100, now);
				await mouse("mouseWheel", x, y, { deltaX: 0, deltaY: 240, button: "none", clickCount: 0 });
				await until("scrollY", 240, "owner");
				await inPage("scrollTo(0, 0)", "owner");
			}
			await handBack();
		});

		panel("fits the panel, and shows a phone, a tablet and a turned size", async () => {
			const { browser } = page;
			const sized = (width: number, height: number) => until("[innerWidth, innerHeight]", [width, height], "owner");
			/** Waits until the picture has this width too, sharp or not. */
			const pictured = (width: number) =>
				browser.wait(`[1, 2].includes(document.querySelector('${SCREEN} img')?.naturalWidth / ${width})`);
			await size("phone");
			await sized(390, 844);
			await pictured(390);
			assert.equal(
				await browser.evaluate(
					`document.querySelector('${PANE} [data-browser-size]').getAttribute("aria-pressed")`,
				),
				"true",
			);
			await browser.click("[data-browser-size-turn]");
			await sized(844, 390);
			await pictured(844);
			await browser.wait(`document.querySelector("[data-browser-width]")?.value === "844" &&
				document.querySelector("[data-browser-height]")?.value === "390"`);
			await size("tablet");
			await sized(768, 1024);
			await closeSizes();
			await sleep(600);
			await shot("tablet");
			await size("fit");
			await closeSizes();
			await fitted();
			const room = await browser.box(SCREEN);
			await sized(Math.round(room.width), Math.round(room.height));
			await browser.size({ width: 1100, height: 800, phone: false });
			await fitted();
			await control("human");
			const { width } = await browser.box(PANE);
			assert.ok(width < 330, `${width}`);
			assert.deepEqual(await clipped(), []);
			await sleep(600);
			await shot("page-narrow");
			await browser.click(`${PANE} [data-browser-more]`);
			await browser.wait(`document.querySelector("[data-browser-menu-item=new]") !== null`);
			await still(page.browser);
			await shot("more-narrow");
			await browser.click("[data-browser-menu-item=new]");
			await browser.wait(`document.querySelectorAll('${PANE} [data-browser-tab]').length === 2`);
			await shown("blank");
			assert.deepEqual(await clipped(), []);
			await still(page.browser);
			await shot("tabs-narrow");
			await browser.click(`${PANE} [data-browser-tab]:nth-of-type(2) button:last-of-type`);
			await shown("page");
			await browser.click(`${PANE} [data-browser-size]`);
			await browser.wait(`document.querySelector("[data-browser-sizes]") !== null`);
			await still(page.browser);
			await shot("size-narrow");
			await closeSizes();
			await handBack();
		});

		panel("keeps developer tools and files one press away", async () => {
			const { browser } = page;
			// What the page logged while the person was in control is theirs alone, and gone once they handed back.
			await run("agent", { action: "reload" });
			for (const width of [1100, 1600]) {
				await browser.size({ width, height: 800, phone: false });
				const narrow = width === 1100 ? "-narrow" : "";
				await drawer("tools");
				await output("the shop is open");
				assert.deepEqual(await clipped(), []);
				await still(page.browser);
				await shot(`tools${narrow}`);
				await drawer("files");
				assert.deepEqual(await clipped(), []);
				await still(page.browser);
				await shot(`files${narrow}`);
				await browser.click(`${PANE} [data-browser-drawer-close]`);
			}
			await drawer("tools");
			await browser.click("[data-browser-panel=network]");
			await output("/offer.json");
			await browser.click("[data-browser-panel=errors]");
			await output("no more oak");
			await inPage(`console.error("nor beech")`);
			await browser.click("[data-browser-refresh]");
			await output("nor beech");
			// Had it taken over, it would not get idle by itself.
			await control("idle");
			await browser.click("[data-browser-panel=element]");
			await fitted();
			await inPage("presses.length = 0");
			await press(...(await middleOf("#hero")), await viewport());
			await output("#hero");
			await output("rgb(120, 50, 20)");
			assert.deepEqual(await inPage("presses", "owner"), []);
			assert.deepEqual(await clipped(), []);
			await still(page.browser);
			await shot("element");
			await drawer("files");
			await browser.type("[data-browser-selector]", "#file");
			await browser.type("[data-browser-path]", "offer.json");
			await browser.click("[data-browser-transfer]");
			await browser.wait(`document.querySelector("[data-browser-transferred]") !== null`);
			assert.equal(await inPage("document.querySelector('#file').files[0].name", "owner"), "offer.json");
			await browser.click("[data-browser-direction=download]");
			await browser.type("[data-browser-selector]", "#report");
			await browser.type("[data-browser-path]", "sold.txt");
			await browser.click("[data-browser-transfer]");
			await browser.wait(`document.querySelector("[data-browser-transferred]") !== null`);
			assert.equal(await readFile(join(folder, "sold.txt"), "utf8"), "All sold.");
			// The same again would write over it: refused, in one line, and the way back stays.
			await browser.click("[data-browser-transfer]");
			await browser.wait(`document.querySelector('${PANE} [data-browser-error]') !== null`);
			assert.match(await browser.text(`${PANE} [data-browser-error]`), /a file of that name/);
			await shot("trouble");
			await browser.click(`${PANE} [data-browser-drawer-close]`);
			await handBack();
		});

		panel("keeps the picture and the developer tools with their tab", async () => {
			const { browser } = page;
			const front = async () => (await run("owner", { action: "state" })).state?.active ?? assert.fail("no state");
			const open = async (tab: string) => {
				await browser.click(`${PANE} [data-browser-tab="${tab}"] button`);
				await browser.wait(`document.querySelector('${PANE} [data-browser-tab="${tab}"] [aria-current]') !== null`);
				await fitted();
			};
			const late = (has: string) => browser.evaluate(`void (lateAnswer = { has: ${JSON.stringify(has)} })`);
			const isLate = () => browser.wait("lateAnswer.give !== undefined");
			const nowIt = async () => {
				await browser.evaluate("void lateAnswer.give()");
				await sleep(300);
			};
			const reads = () =>
				browser.evaluate<string>(
					`document.querySelector('${PANE} [data-browser-output]')?.textContent ?? "nothing"`,
				);
			await narrowShop();
			await run("agent", { action: "reload" });
			const shop = await front();
			await drawer("tools");
			await browser.click("[data-browser-panel=console]");
			await output("the shop is open");
			await fitted();
			// Whatever the panel draws from here on, also for a moment: the tab in front, its picture, the tools' lines.
			await browser.evaluate(`(() => {
				const pane = document.querySelector('${PANE}');
				window.drawn = [];
				window.drawing = new MutationObserver(() => drawn.push([
					pane.querySelector("[data-browser-tab]:has([aria-current])")?.dataset.browserTab ?? ${JSON.stringify(shop)},
					pane.querySelector("[data-browser-screen] img")?.src,
					pane.querySelector("[data-browser-output]")?.textContent,
				]));
				drawing.observe(pane, { subtree: true, childList: true, attributes: true, characterData: true });
			})()`);
			await run("agent", { action: "new", url: `http://${url}/two` });
			const second = await front();
			// The tab came to the front before its page was there: the tools read that only when asked again.
			for (let turn = 0; turn < 100 && !(await reads()).includes("only stools here"); turn++) {
				await browser.click("[data-browser-refresh]");
				await sleep(50);
			}
			await output("only stools here");
			await fitted();
			await open(shop);
			await output("the shop is open");
			// The shop's lines come once the other tab is in front.
			await late("the shop is open");
			await browser.click("[data-browser-refresh]");
			await isLate();
			await open(second);
			await output("only stools here");
			await nowIt();
			assert.match(await reads(), /only stools here/);
			const drawn = await browser.evaluate<[string, string | null, string | null][]>("drawing.disconnect(), drawn");
			for (const [tab, , lines] of drawn)
				assert.doesNotMatch(lines ?? "", tab === shop ? /only stools here/ : /the shop is open/);
			const pictures = (of: string) => new Set(drawn.flatMap(([tab, src]) => (tab === of && src ? [src] : [])));
			assert.ok(pictures(shop).size > 0 && pictures(second).size > 0);
			assert.deepEqual(
				[...pictures(shop)].filter((src) => pictures(second).has(src)),
				[],
			);
			// What a press found is the tab's too, also when it is found late.
			await browser.click("[data-browser-panel=element]");
			await fitted();
			await press(...(await middleOf("#second", "owner")), await viewport("owner"));
			await output("#second");
			await open(shop);
			assert.doesNotMatch(await reads(), /#second/);
			await late("#said");
			await press(...(await middleOf("#said", "owner")), await viewport("owner"));
			await isLate();
			await open(second);
			await nowIt();
			assert.match(await reads(), /#second/);
			await open(shop);
			await output("#said");
			await browser.click(`${PANE} [data-browser-drawer-close]`);
			await narrowShop();
		});

		panel("tells a failure in full, also in the narrowest panel", async () => {
			await narrowShop();
			// A port nobody listens on.
			const nobody = createServer();
			await new Promise<void>((done) => nobody.listen(0, "localhost", done));
			const address = nobody.address();
			assert(address && typeof address !== "string");
			await new Promise((done) => nobody.close(done));
			const height = `document.querySelector('${FOOT}').getBoundingClientRect().height`;
			const before = await page.browser.evaluate<number>(height);
			await typeAddress(`localhost:${address.port}`);
			await failure(/Nothing answers there/);
			assert.equal(await page.browser.evaluate(height), before);
			assert.deepEqual(await clipped(), []);
			await sleep(600);
			await shot("trouble-narrow");
			await typeAddress("nope.invalid");
			await failure(/no such address/);
		});

		panel("tells every failure in its own words, not in Chromium's", async () => {
			const { browser } = page;
			// As a dev server on every address of the computer says it: 0.0.0.0, and without encryption.
			const plain = createServer((_, response) => response.end("ok"));
			await new Promise<void>((done) => plain.listen(0, "0.0.0.0", done));
			try {
				const address = plain.address();
				assert(address && typeof address !== "string");
				await narrowShop();
				for (const [typed, says] of [
					[`0.0.0.0:${address.port}`, /no secure connection.*http:\/\//],
					[`${url}/loop`, /leads back to itself/],
					["localhost:1", /on another one/],
				] as const) {
					await typeAddress(typed);
					await failure(says);
					await addressReads(typed);
				}
			} finally {
				plain.closeAllConnections();
				plain.close();
			}
			await narrowShop();
			await drawer("files");
			for (const [selector, path, says] of [
				["#file", ".", /not a file inside the project/],
				["#hero", "offer.json", /not a file field/],
				["##", "offer.json", /doesn’t describe a part/],
				["p", "offer.json", /fits several things/],
			] as const) {
				// Another direction and back empties the fields.
				await browser.click("[data-browser-direction=download]");
				await browser.click("[data-browser-direction=upload]");
				await browser.type("[data-browser-selector]", selector);
				await browser.type("[data-browser-path]", path);
				await browser.click("[data-browser-transfer]");
				await failure(says);
				await browser.click(`${PANE} [data-browser-error] ~ button`);
				await browser.wait(`document.querySelector('${PANE} [data-browser-error]') === null`);
			}
			await browser.click(`${PANE} [data-browser-drawer-close]`);
		});

		panel("says that a file's address was neither opened nor saved", async () => {
			await narrowShop();
			const files = await readdir(folder);
			await typeAddress(`${url}/report.txt`);
			await failure(/a file, not a page.*neither opened nor saved/);
			assert.deepEqual(await readdir(folder), files);
			await addressReads(`${url}/report.txt`);
			await shot("file-narrow");
			// The page is still the one before: once the person goes on with it, the field says so.
			await press(200, 40, (await run("owner", { action: "state" })).state?.viewport ?? assert.fail("no state"));
			await addressReads(url);
		});

		panel("keeps the address that did not open, to correct or try again", async () => {
			const { browser } = page;
			await narrowShop();
			// A port nobody listens on yet.
			const late = createServer((_, response) => {
				response.setHeader("content-type", "text/html");
				response.end("<!doctype html><title>Late, but here</title>");
			});
			await new Promise<void>((done) => late.listen(0, "localhost", done));
			const address = late.address();
			assert(address && typeof address !== "string");
			const { port } = address;
			await new Promise((done) => late.close(done));
			try {
				// From an open page, then from an empty tab.
				await typeAddress(`localhost:${port}`);
				await failure(/Nothing answers there/);
				await addressReads(`localhost:${port}`);
				await run("owner", { action: "new" });
				await shown("blank");
				// Not even an address: it stays as typed.
				await typeAddress("no address");
				await failure(/no such address/);
				await addressReads("no address");
				await browser.escape();
				await typeAddress(`localhost:${port}`);
				await shown("page");
				await failure(/Nothing answers there/);
				await addressReads(`localhost:${port}`);
				await new Promise<void>((done) => late.listen(port, "localhost", done));
				await browser.click(`${PANE} [data-browser-reload]`);
				const opened = async () =>
					(await run("owner", { action: "state" })).state?.tabs.some(({ title }) => title === "Late, but here");
				for (let turn = 0; turn < 100 && !(await opened()); turn++) await sleep(50);
				assert.ok(await opened(), "the page opens once its server runs");
				await addressReads(`localhost:${port}`);
				await browser.wait(`document.querySelector('${PANE} [data-browser-error]') === null`);
				// Over a page that did not open, another address that brings none leaves that one in front.
				late.closeAllConnections();
				await new Promise((done) => late.close(done));
				await typeAddress(`localhost:${port}/again`);
				await failure(/Nothing answers there/);
				await typeAddress(`${url}/report.txt`);
				await failure(/a file, not a page/);
				await browser.click(`${PANE} [data-browser-error] ~ button`);
				await addressReads(`localhost:${port}/again`);
				await handBack();
				const told = (await run("agent", { action: "tabs" })).result as BrowserState;
				assert.equal(told.tabs.find(({ id }) => id === told.active)?.url, `http://localhost:${port}/again`);
				await new Promise<void>((done) => late.listen(port, "localhost", done));
				await browser.click(`${PANE} [data-browser-reload]`);
				await atOnce("the page in the row opened", () => titled("Late, but here"));
				await addressReads(`localhost:${port}/again`);
			} finally {
				late.closeAllConnections();
				late.close();
			}
		});

		panel("shows where Pi went after the address was only read", async () => {
			await narrowShop();
			await page.browser.click(ADDRESS);
			await addressReads(`http://${url}/`);
			await run("agent", { action: "navigate", url: `http://${url}/two` });
			await page.browser.click('[aria-label="Message"]');
			await addressReads(`${url}/two`);
			await run("agent", { action: "navigate", url: `http://${url}/` });
			await addressReads(url);
		});

		panel("shows the page's address after a link and after Back, not what was typed before", async () => {
			await narrowShop();
			await typeOver("sho");
			await press(...(await middleOf("#two")), await viewport());
			await addressReads(`${url}/two`);
			await typeOver("sho");
			await page.browser.click(`${PANE} [data-browser-back]`);
			await addressReads(url);
			// Two quick presses on Back are two pages back.
			await run("owner", { action: "navigate", url: `http://${url}/two` });
			await run("owner", { action: "navigate", url: `http://${url}/offer.json` });
			await addressReads(`${url}/offer.json`);
			await page.browser.click(`${PANE} [data-browser-back]`);
			await page.browser.click(`${PANE} [data-browser-back]`);
			await addressReads(url);
		});

		panel("hands back at once while a page loads", async () => {
			await startLoading("/never");
			await page.browser.click(`${PANE} [data-browser-hand-back]`);
			await atOnce("the agent was let in", () =>
				run("agent", { action: "tabs" }).then(
					() => true,
					() => false,
				),
			);
			await control("idle");
			await run("agent", { action: "navigate", url: `http://${url}/two` });
			assert.match(String((await run("agent", { action: "read" })).result), /Two/);
			// A page that comes after all is the one Pi reads.
			await startLoading("/held");
			await page.browser.click(`${PANE} [data-browser-hand-back]`);
			await control("idle");
			const read = run("agent", { action: "read" });
			await sleep(300);
			release();
			assert.match(String((await read).result), /Buy/);
		});

		panel("opens another address in place of one that still loads", async () => {
			await startLoading("/never");
			// Something says so meanwhile, and what was typed stays.
			await page.browser.wait(`document.querySelector('${PANE} [data-browser-loading]') !== null`);
			await addressReads(`${url}/never`);
			await shot("loading-narrow");
			await typeAddress(`${url}/two`);
			await atOnce("the second page came", () => titled("Second page"));
			await addressReads(`${url}/two`);
			// The first one's end is no news.
			for (const mark of ["error", "loading"])
				assert.equal(await page.browser.evaluate(`document.querySelector('${PANE} [data-browser-${mark}]')`), null);
		});

		panel("gives a press to the page that is shown, not to the one that loads", async () => {
			await narrowShop();
			await inPage(`addEventListener("mousedown", () => void fetch("/shown"))`);
			await startLoading("/held", false);
			const before = hits;
			const size = (await run("owner", { action: "state" })).state?.viewport ?? assert.fail("no state");
			await press(200, 40, size);
			await sleep(1000);
			release();
			await atOnce("the held page came", () => titled("Held page"));
			await sleep(1000);
			assert.deepEqual({ asked, hits: hits - before }, { asked: ["/held", "/shown"], hits: 0 });
		});

		panel("keeps the open tab in view", async () => {
			const { browser } = page;
			await narrowShop();
			const inView = async () => {
				await sleep(500);
				const [row, tab] = await browser.evaluate<[number[], number[]]>(`(() => {
					const tab = document.querySelector('${PANE} [data-browser-tab]:has([aria-current])');
					return [tab.parentElement, tab].map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right].map(Math.round));
				})()`);
				assert.ok(tab[0] >= row[0] && tab[1] <= row[1], `the open tab at ${tab}, the row at ${row}`);
			};
			for (let more = 0; more < 4; more++) await run("owner", { action: "new", url: `http://${url}/two` });
			await browser.wait(`document.querySelectorAll('${PANE} [data-browser-tab]').length === 5`);
			await inView();
			await shot("many-tabs-narrow");
			const { tabs } = (await run("owner", { action: "state" })).state ?? assert.fail("no state");
			await run("owner", { action: "switch", tab: tabs[0]?.id ?? "" });
			await inView();
			// Also when the panel gets narrower.
			await browser.size({ width: 1600, height: 800, phone: false });
			await run("owner", { action: "switch", tab: tabs[4]?.id ?? "" });
			await inView();
			await browser.size({ width: 1100, height: 800, phone: false });
			await inView();
			await narrowShop();
		});

		const commenting = (on: boolean) =>
			page.browser.wait(
				`document.querySelector('${PANE} [data-browser-comment]')?.getAttribute("aria-pressed") === "${on}"`,
			);
		const CARD = `${PANE} [data-browser-card]`;
		/** Waits for the card, its field with the focus, whole inside the stage and with all its buttons. */
		const card = async (where: "beside" | "foot") => {
			await page.browser.wait(`document.activeElement?.matches('${CARD} textarea')`);
			assert.deepEqual(
				await page.browser.evaluate(`(() => {
					const card = document.querySelector('${CARD}');
					const stage = card.parentElement.getBoundingClientRect();
					const box = card.getBoundingClientRect();
					const cut = [card, ...card.querySelectorAll("button, textarea")].filter((e) => {
						const r = e.getBoundingClientRect();
						return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom ||
							r.left < stage.left || r.right > stage.right || r.top < stage.top || r.bottom > stage.bottom;
					});
					return [card.dataset.browserCard, card.scrollHeight - card.clientHeight, cut.length];
				})()`),
				[where, 0, 0],
			);
		};
		const write = (text: string) => page.browser.call("Input.insertText", { text });
		/** Erases the letter before the caret. */
		const erase = () =>
			page.browser.call("Input.dispatchKeyEvent", {
				type: "rawKeyDown",
				key: "Backspace",
				code: "Backspace",
				windowsVirtualKeyCode: 8,
			});
		const count = (selector: string, wanted: number) =>
			page.browser.wait(`document.querySelectorAll(${JSON.stringify(`${PANE} ${selector}`)}).length === ${wanted}`);
		/** Points at something on the page while commenting, and writes. */
		const comment = async (selector: string, text: string, where: "beside" | "foot" = "beside") => {
			await press(...(await middleOf(selector, "owner")), await viewport("owner"));
			await card(where);
			await write(text);
		};
		const gone = (selector: string) =>
			page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
		const startComment = async () => {
			await page.browser.click(`${PANE} [data-browser-comment]`);
			await commenting(true);
			await control("human");
		};
		/** What the person sent last, once the chat shows this in it. */
		const inChat = async (has: string) => {
			const last = `[...document.querySelectorAll('[aria-label="Conversation"] [role=article], [aria-label="Conversation"] article')]
				.filter((e) => e.innerText.includes(${JSON.stringify(has)})).at(-1)`;
			await page.browser.wait(`${last} !== undefined`);
			await page.browser.wait(`${last}.outerHTML.includes("browser-1.jpg")`);
			return page.browser.evaluate<{ text: string; html: string }>(
				`(() => { const e = ${last}; return { text: e.innerText, html: e.outerHTML }; })()`,
			);
		};
		/** Where a pin's outline or the pin itself begins, on the shown page. */
		const pinAt = (number: number) =>
			page.browser.evaluate<[number, number]>(`(() => {
				const pin = document.querySelector('${PANE} [data-browser-pin="${number}"]').getBoundingClientRect();
				const page = document.querySelector('${SCREEN}').getBoundingClientRect();
				return [pin.x + pin.width / 2 - page.x, pin.y + pin.height / 2 - page.y];
			})()`);
		const wideShop = async () => {
			await narrowShop();
			await page.browser.size({ width: 1600, height: 960, phone: false });
			await page.browser.wait(`document.querySelector('${PANE}').offsetWidth > 416`);
			await fitted();
		};

		/** Pi has one layout for a phone and one for a wide window: the panel is a new one in each. */
		const turn = async (width: number, height: number, phone = true) => {
			await page.browser.evaluate(`document.querySelector('${PANE}').setAttribute("data-test-before", "")`);
			await page.browser.size({ width, height, phone });
			await page.browser.wait(`document.querySelector('${PANE}:not([data-test-before])') !== null`);
			await shown("page");
		};

		comments("a comment goes to the chat with its picture", async () => {
			const { browser } = page;
			await wideShop();
			await inPage("presses.length = 0");
			await startComment();
			assert.match(await browser.text(FOOT), /Click what you mean, or drag around it/);
			await shot("comment-start");
			const size = await viewport("owner");
			await comment("#hero", "Say it warmer");
			await sleep(500);
			await shot("comment");
			await browser.click(`${CARD} [data-browser-send]`);
			const { text, html } = await inChat("Say it warmer");
			assert.match(text, /#hero/);
			assert.ok(text.includes(`"width":${size.width},"height":${size.height}`), text);
			assert.doesNotMatch(html, /browser-2\.jpg/);
			assert.doesNotMatch(text, /\/9j\//);
			await commenting(false);
			await browser.wait(`document.querySelector('${FOOT} output').textContent === "Sent to Pi."`);
			// The page never heard of it, and Pi waits until it is handed back.
			await control("human");
			assert.deepEqual(await inPage("presses", "owner"), []);
			await assert.rejects(run("agent", { action: "read" }), /human control/);
			await gone(CARD);
			await gone(`${PANE} [data-browser-comments]`);
			await shot("sent");
			await handBack();
		});

		comments("comments are added, changed and removed before they are sent", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "First", "foot");
			assert.deepEqual(await clipped(), []);
			await still(page.browser);
			await shot("comment-narrow");
			// With words in the card, a press on the page is nothing.
			await press(...(await middleOf("#paint", "owner")), await viewport("owner"));
			await sleep(400);
			assert.equal(await browser.evaluate(`document.querySelector('${CARD} textarea').value`), "First");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await count("[data-browser-pin]", 1);
			// An empty one goes to where the next press is, and away with Escape.
			await press(...(await middleOf("#offer", "owner")), await viewport("owner"));
			await card("foot");
			await count("[data-browser-pin]", 2);
			await browser.escape();
			await gone(CARD);
			await count("[data-browser-pin]", 1);
			await comment("#offer", "Second", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await comment("#hero", "Third", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await count("[data-browser-pin]", 3);
			assert.deepEqual(await clipped(), []);
			await still(page.browser);
			await shot("comments-narrow");
			// They stay without the mode, and with another tab in front.
			await browser.click(`${PANE} [data-browser-comment]`);
			await commenting(false);
			await count("[data-browser-pin]", 0);
			await browser.wait(`document.querySelector('${PANE} [data-browser-comments]').textContent === "3"`);
			await run("owner", { action: "new", url: `http://${url}/two` });
			await browser.wait(`document.querySelectorAll('${PANE} [data-browser-tab]').length === 2`);
			await fitted();
			await startComment();
			await sleep(300);
			await count("[data-browser-pin]", 0);
			await browser.click(`${PANE} [data-browser-comments]`);
			await browser.wait(`document.querySelector("[data-browser-comment-of='3']") !== null`);
			await still(page.browser);
			await shot("comment-list-narrow");
			await browser.click("[data-browser-remove='3']");
			await gone("[data-browser-comment-of='3']");
			// The list gets lower.
			await sleep(300);
			await browser.type("[data-browser-message]", "Please do both");
			// One of another tab can be changed from here.
			await browser.click("[data-browser-comment-of='2']");
			await card("foot");
			await write(" thoughts");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await browser.click(`${PANE} [data-browser-tab] button`);
			await count("[data-browser-pin]", 2);
			// The second tab's row made the room lower: the page keeps its size, and so its pins.
			await sleep(1000);
			assert.equal(await browser.evaluate(`document.querySelectorAll('${PANE} [data-browser-pin]').length`), 2);
			await browser.click(`${PANE} [data-browser-pin="1"]`);
			await card("foot");
			await browser.wait(`document.querySelector('${CARD} textarea').value === "First"`);
			await write(" of all");
			await browser.call("Input.dispatchKeyEvent", {
				type: "rawKeyDown",
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
				modifiers: 2,
			});
			const { text, html } = await inChat("Second thoughts");
			assert.match(text, /Please do both.*1\. First of all.*2\. Second thoughts/s);
			assert.doesNotMatch(text, /Third/);
			assert.match(html, /browser-2\.jpg/);
			assert.doesNotMatch(html, /browser-3\.jpg/);
			await gone(`${PANE} [data-browser-comments]`);
			await narrowShop();
		});

		comments("sends a message for all only with the comments it was written for", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "Old one", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await browser.click(`${PANE} [data-browser-comments]`);
			await browser.type("[data-browser-message]", "Stale words for all");
			// Closed, the list still says that something goes along.
			await count("[data-browser-with-message]", 1);
			assert.match(
				await browser.evaluate(`document.querySelector('${PANE} [data-browser-comments]').ariaLabel`),
				/^1 comment and a message for all$/,
			);
			assert.deepEqual(await clipped(), []);
			await shot("comment-message-narrow");
			await browser.click("[data-browser-remove='1']");
			await gone(`${PANE} [data-browser-comments]`);
			await sleep(300);
			await comment("#offer", "New one", "foot");
			await browser.click(`${CARD} [data-browser-send]`);
			const { text } = await inChat("New one");
			assert.doesNotMatch(text, /Stale words/);
			await narrowShop();
		});

		comments("sends what is kept also beside an empty card", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "Kept alone", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await press(...(await middleOf("#offer", "owner")), await viewport("owner"));
			await card("foot");
			await count("[data-browser-foot] [data-browser-send]", 1);
			assert.deepEqual(await clipped(), []);
			await shot("comment-empty-narrow");
			// With words the card sends both, and the foot none.
			await write("x");
			await count("[data-browser-foot] [data-browser-send]", 0);
			await erase();
			await count("[data-browser-foot] [data-browser-send]", 1);
			await browser.click(`${FOOT} [data-browser-send]`);
			const { text } = await inChat("Kept alone");
			assert.doesNotMatch(text, /2\. /);
			// A kept one without its words is taken away, not sent with those it had.
			await startComment();
			await comment("#hero", "z", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await browser.click(`${PANE} [data-browser-pin="1"]`);
			await card("foot");
			await erase();
			await count("[data-browser-foot] [data-browser-send]", 0);
			assert.equal(await browser.text(`${CARD} [data-browser-add]`), "Remove");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(`${PANE} [data-browser-comments]`);
			await narrowShop();
		});

		comments("a drag comments on an area", async () => {
			const { browser } = page;
			await wideShop();
			await startComment();
			const size = await viewport("owner");
			await mouse("mousePressed", ...(await at(200, 180, size)));
			await mouse("mouseMoved", ...(await at(120, 100, size)), { buttons: 1 });
			await mouse("mouseMoved", ...(await at(60, 60, size)), { buttons: 1 });
			await mouse("mouseReleased", ...(await at(60, 60, size)));
			await card("beside");
			await write("All of this is loud");
			await still(page.browser);
			await shot("comment-area");
			await browser.click(`${CARD} [data-browser-send]`);
			const { text } = await inChat("All of this is loud");
			assert.ok(text.includes('"region":{"x":60,"y":60,"width":140,"height":120}'), text);
			await control("human");
			await handBack();
		});

		comments("a pin stays with what it is on, also after a scroll", async () => {
			const { browser } = page;
			await wideShop();
			// A bar that stays, and a list that scrolls by itself, on the busiest page there is.
			await inPage(`(() => {
				document.body.style.background = "repeating-linear-gradient(45deg, black 0 12px, white 12px 24px)";
				document.body.insertAdjacentHTML("beforeend", \`<div id="bar" style="position:fixed;top:300px;left:300px;width:90px;height:30px;background:white">Bar</div>
					<div id="list" style="position:absolute;top:360px;left:300px;width:160px;height:120px;overflow:auto;background:white">
					<p style="height:40px"></p><p id="row" style="height:30px;background:black">Row</p><p style="height:400px"></p></div>
					<div id="word" style="position:absolute;top:520px;left:300px"><o:p style="display:block;width:90px;height:30px;background:white">Word</o:p></div>\`);
			})()`);
			await startComment();
			for (const [selector, text] of [
				["#paint", "Smaller"],
				["#bar", "Stays"],
				["#row", "Rounder"],
				// A name no selector has as it is.
				["#word > :first-child", "Shorter"],
			] as const) {
				await comment(selector, text);
				await browser.click(`${CARD} [data-browser-add]`);
				await gone(CARD);
			}
			await count("[data-browser-pin]", 4);
			await sleep(500);
			await shot("pins-busy");
			const before = [await pinAt(1), await pinAt(2), await pinAt(3), await pinAt(4)];
			/** Waits until the pins moved this far down since. */
			const moved = async (by: readonly number[]) => {
				let now: number[] = [];
				for (let turn = 0; turn < 60; turn++) {
					now = [];
					for (const [index, from] of before.entries())
						now.push(Math.round((await pinAt(index + 1))[1] - from[1]));
					if (now.every((each, index) => Math.abs(each - (by[index] ?? 0)) <= 1)) return;
					await sleep(50);
				}
				assert.deepEqual(now, by);
			};
			await inPage(`document.querySelector("#list").scrollTop = 20`, "owner");
			await moved([0, 0, -20, 0]);
			const [x, y] = await at(40, 400, await viewport("owner"));
			await mouse("mouseWheel", x, y, { deltaX: 0, deltaY: 60, button: "none", clickCount: 0 });
			await until("scrollY", 60, "owner");
			await moved([-60, 0, -80, -60]);
			// Scrolled out of its list it has no pin, though the page there is in view.
			await inPage(`document.querySelector("#list").scrollTop = 200`, "owner");
			await gone(`${PANE} [data-browser-pin="3"]`);
			await count("[data-browser-pin]", 3);
			await shot("pins-list");
			await inPage(`document.querySelector("#list").scrollTop = 20`, "owner");
			await count("[data-browser-pin]", 4);
			await moved([-60, 0, -80, -60]);
			// Out of view there is none; another address and another size have none either.
			await inPage("scrollTo(0, 900)", "owner");
			await count("[data-browser-pin]", 1);
			await inPage("scrollTo(0, 0)", "owner");
			await count("[data-browser-pin]", 4);
			await size("phone");
			await count("[data-browser-pin]", 0);
			await size("fit");
			await closeSizes();
			await fitted();
			await count("[data-browser-pin]", 4);
			await run("owner", { action: "navigate", url: `http://${url}/two` });
			await count("[data-browser-pin]", 0);
			await handBack();
			await commenting(false);
			await browser.click(`${PANE} [data-browser-comments]`);
			for (let left = 4; left > 0; left--) {
				await browser.click("[data-browser-remove='1']");
				await gone(`[data-browser-remove='${left}']`);
				// The list gets lower.
				await sleep(300);
			}
			await gone(`${PANE} [data-browser-comments]`);
			await narrowShop();
		});

		comments("outlines what was pressed, in whatever it stands", async () => {
			const { browser } = page;
			await wideShop();
			// A form with a field named "children", a popover in a box that cuts off, a list that places its badge,
			// and a component with a list of its own.
			await inPage(`(() => {
				document.body.insertAdjacentHTML("beforeend", \`<div style="position:absolute;top:300px;left:24px;background:white">
					<form><p style="height:40px;margin:0">Guests</p><p class="when" style="height:40px;margin:0">When</p>
						<select name="children"><option>0<option>1</select></form></div>
					<div style="position:absolute;top:440px;left:24px;transform:translateX(0);width:120px;height:20px;overflow:hidden">Slide
						<div popover id="tip" style="inset:460px auto auto 24px;width:140px;height:60px"><p id="free" style="margin:0">Free</p></div></div>
					<div id="shelf" style="position:absolute;top:300px;left:300px;translate:0 0;width:140px;height:120px;overflow:auto;background:white">
						<div style="height:600px"></div><b id="badge" style="position:absolute;top:20px;left:0;width:60px;height:30px">New</b></div>
					<p class="long" id="\${"a".repeat(17000)}" style="position:absolute;top:440px;left:300px;height:30px;margin:0;background:white">Long</p>
					<my-cart style="position:absolute;top:560px;left:24px"></my-cart>\`);
				document.querySelector("my-cart").attachShadow({ mode: "open" }).innerHTML = \`<div class="list"
					style="width:160px;height:100px;overflow:auto;background:white"><p style="height:50px;margin:0">Cart</p>
					<button class="pay" style="display:block;width:80px;height:30px">Pay</button><p style="height:300px"></p></div>\`;
				document.querySelector("#tip").showPopover();
			})()`);
			await startComment();
			for (const selector of [".when", "#free", "#badge", ".long", "my-cart >> .pay"]) {
				await comment(selector, `On ${selector}`);
				const [x, y] = await middleOf(selector, "owner");
				// Also after the server said where it is now.
				await sleep(300);
				assert.deepEqual(
					await browser.evaluate(`(() => {
						const outline = document.querySelector('${PANE} [data-browser-outline]')?.getBoundingClientRect();
						const page = document.querySelector('${SCREEN}').getBoundingClientRect();
						if (!outline) return "none";
						return [outline.x + outline.width / 2 - page.x - ${x}, outline.y + outline.height / 2 - page.y - ${y}]
							.map((off) => Math.abs(off) <= 1);
					})()`),
					[true, true],
					selector,
				);
				if (selector === "#free") await shot("comment-popover");
				await browser.click(`${CARD} [data-browser-add]`);
				await gone(CARD);
			}
			await count("[data-browser-pin]", 5);
			// The fourth has a name too long to ask after: the page stays all the same.
			for (let turn = 0; turn < 40; turn++) {
				assert.equal(await browser.evaluate(`document.querySelector('${PANE}').dataset.browserState`), "page");
				await sleep(50);
			}
			await inPage(`document.querySelector("#shelf").scrollTop = 100`, "owner");
			await gone(`${PANE} [data-browser-pin="3"]`);
			await count("[data-browser-pin]", 4);
			await shot("pins-in-boxes");
			await inPage(`document.querySelector("my-cart").shadowRoot.querySelector(".list").scrollTop = 200`, "owner");
			await gone(`${PANE} [data-browser-pin="5"]`);
			await count("[data-browser-pin]", 3);
			await browser.click(`${PANE} [data-browser-comments]`);
			for (let left = 5; left > 1; left--) {
				await browser.click(`[data-browser-remove='${left}']`);
				await gone(`[data-browser-remove='${left}']`);
				// The list gets lower.
				await sleep(300);
			}
			await browser.escape();
			await gone("[data-browser-comment-list]");
			await browser.click(`${FOOT} [data-browser-send]`);
			const { text } = await inChat("On .when");
			// The selector Pi gets means what was pressed.
			assert.match(text, /form:nth-child\(1\) > p:nth-child\(2\)/);
			await narrowShop();
		});

		comments("a press beside a card with words in it changes nothing", async () => {
			const { browser } = page;
			await wideShop();
			await startComment();
			await comment("#hero", "Abc");
			const field = () =>
				browser.evaluate<unknown[]>(
					`[document.querySelector('${CARD} textarea')?.value, document.activeElement?.tagName]`,
				);
			const { width, height } = await viewport("owner");
			const corner = await at(width - 30, height - 30, { width, height });
			/** Whether the letter still gets to the words after a press there, with real keys. */
			const typesOn = async (letter: string, [x, y]: readonly [number, number], more: object = {}) => {
				const [words] = await field();
				await mouse("mousePressed", x, y, more);
				await mouse("mouseReleased", x, y, more);
				await key(letter, letter);
				assert.deepEqual(await field(), [`${words}${letter}`, "TEXTAREA"], letter);
			};
			await typesOn("x", corner);
			await typesOn("y", corner, { button: "right", buttons: 2 });
			// The card's own title, and its own pin.
			const card = await browser.box(CARD);
			await typesOn("z", [card.x + 40, card.y + 16]);
			const pin = await browser.box(`${PANE} [data-browser-pin="1"]`);
			await typesOn("!", [pin.x + pin.width / 2, pin.y + pin.height / 2]);
			// Escape drops the card, and commenting goes on.
			await mouse("mousePressed", ...corner);
			await mouse("mouseReleased", ...corner);
			await browser.escape();
			await gone(CARD);
			await commenting(true);
			await count("[data-browser-comments]", 0);
			// Also from the page, where Tab leads.
			await comment("#hero", "Def");
			await browser.evaluate(`document.querySelector('${SCREEN}').focus()`);
			await browser.escape();
			await gone(CARD);
			await commenting(true);
			await count("[data-browser-comments]", 0);
			// And beside a page of a fixed size.
			await size("phone");
			await closeSizes();
			await comment("#hero", "Ghi", (await browser.box(PANE)).height < 480 ? "foot" : "beside");
			const stage = await browser.box(`${PANE} [data-browser-screen]`);
			await typesOn("j", [stage.x - 6, stage.y + 100]);
			await browser.escape();
			await gone(CARD);
			await size("fit");
			await closeSizes();
			await narrowShop();
		});

		comments("comments on what is in a frame of the page", async () => {
			const { browser } = page;
			await wideShop();
			await inPage(`(() => {
				document.body.innerHTML = '<iframe src="/frame" style="position:absolute;top:62px;left:24px;border:0;width:300px;height:400px"></iframe>';
				return new Promise((done) => { document.querySelector("iframe").onload = () => done(1); });
			})()`);
			await startComment();
			const size = await viewport("owner");
			await press(40, 120, size);
			await card("beside");
			// Also after the server said where it is now.
			await sleep(300);
			const outline = () =>
				browser.evaluate<number[]>(`(() => {
					const outline = document.querySelector('${PANE} [data-browser-outline]').getBoundingClientRect();
					const page = document.querySelector('${SCREEN}').getBoundingClientRect();
					return [outline.x - page.x, outline.y - page.y, outline.width, outline.height].map(Math.round);
				})()`);
			assert.deepEqual(await outline(), [24, 102, 90, 40]);
			await write("Say Order");
			await shot("comment-frame");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await mouse("mousePressed", ...(await at(110, 140, size)));
			await mouse("mouseMoved", ...(await at(60, 110, size)), { buttons: 1 });
			await mouse("mouseReleased", ...(await at(60, 110, size)));
			await card("beside");
			await write("Too loud");
			const scrolled = `document.querySelector("iframe").contentWindow.scrollTo`;
			await inPage(`${scrolled}(0, 30)`, "owner");
			await browser.wait(`(() => {
				const outline = document.querySelector('${PANE} [data-browser-outline]').getBoundingClientRect();
				const page = document.querySelector('${SCREEN}').getBoundingClientRect();
				return Math.abs(outline.y - page.y - 80) <= 1;
			})()`);
			// Scrolled out of its frame it has no pin.
			await inPage(`${scrolled}(0, 300)`, "owner");
			await count("[data-browser-pin]", 0);
			await inPage(`${scrolled}(0, 0)`, "owner");
			await count("[data-browser-pin]", 2);
			// Nor has it one while the frame shows something else.
			await inPage(`document.querySelector("iframe").src = "/two"`, "owner");
			await count("[data-browser-pin]", 0);
			await browser.click(`${CARD} [data-browser-send]`);
			const { text } = await inChat("Say Order");
			assert.match(text, /"tag\\?":\\?"button/);
			assert.match(text, /Buy/);
			await narrowShop();
		});

		comments("changes and sends a kept comment also without a page", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "Keep me", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await browser.click(`${PANE} [data-browser-comment]`);
			await commenting(false);
			const { active } = (await run("owner", { action: "state" })).state ?? assert.fail("no state");
			await run("owner", { action: "close", tab: active });
			await run("owner", { action: "resume" });
			await shown("blank");
			await control("idle");
			const open = async () => {
				await browser.click(`${PANE} [data-browser-comments]`);
				await browser.click("[data-browser-comment-of='1']");
				await card("foot");
			};
			await open();
			await still(page.browser);
			await shot("comment-blank-narrow");
			await browser.escape();
			await gone(CARD);
			await count("[data-browser-send]", 1);
			await open();
			await write(" anyway");
			// The card and its words stay when a page comes.
			await run("owner", { action: "new", url: `http://${url}/` });
			await shown("page");
			await browser.wait(`document.querySelector('${CARD} textarea')?.value === "Keep me anyway"`);
			await browser.click(`${CARD} [data-browser-send]`);
			const { text } = await inChat("Keep me anyway");
			assert.match(text, /#hero/);
			await gone(`${PANE} [data-browser-comments]`);
			await narrowShop();
		});

		comments("keeps every comment that could not be sent, and says why", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "Do not lose me", "foot");
			// The connection breaks off under the picture.
			const breakOff = `void (window.realSend = XMLHttpRequest.prototype.send,
				XMLHttpRequest.prototype.send = function () { queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error"))); })`;
			await browser.evaluate(breakOff);
			await browser.click(`${CARD} [data-browser-send]`);
			await failure(/Not sent, your comments are still here\..*browser-1\.jpg/);
			await browser.wait(`document.querySelector('${PANE} [data-browser-comments]').textContent === "1"`);
			await count("[data-browser-pin]", 1);
			assert.deepEqual(await clipped(), []);
			// The list was open when its last comment went, and doesn't come back by itself.
			assert.equal(await browser.evaluate(`document.querySelector("[data-browser-comment-list]")`), null);
			await shot("not-sent-narrow");
			await browser.evaluate("void (XMLHttpRequest.prototype.send = realSend)");
			await shown("page");
			await browser.click(`${FOOT} [data-browser-send]`);
			const { text } = await inChat("Do not lose me");
			assert.match(text, /#hero/);
			await control("human");
			// Taken away instead, the last one takes the failure with it.
			await startComment();
			await comment("#hero", "Never mind", "foot");
			await browser.evaluate(breakOff);
			await browser.click(`${CARD} [data-browser-send]`);
			await failure(/Not sent/);
			await browser.evaluate("void (XMLHttpRequest.prototype.send = realSend)");
			await browser.click(`${PANE} [data-browser-comments]`);
			await browser.click("[data-browser-remove='1']");
			await gone(`${PANE} [data-browser-comments]`);
			await gone(`${PANE} [data-browser-error]`);
			await narrowShop();
		});

		comments("comments on a phone from the stage's foot", async () => {
			const { browser } = page;
			await narrowShop();
			await browser.size({ width: 390, height: 844, phone: true });
			await browser.wait(`document.querySelector('${PANE}')?.offsetWidth === 390`);
			await fitted();
			await startComment();
			await comment("#two", "Bigger", "foot");
			assert.deepEqual(await clipped(), []);
			await still(page.browser);
			await shot("comment-phone");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			assert.deepEqual(await clipped(), []);
			await shot("comments-phone");
			await browser.click(`${PANE} [data-browser-comments]`);
			await browser.click("[data-browser-remove='1']");
			await gone(`${PANE} [data-browser-comments]`);
			await browser.click(`${PANE} [data-browser-comment]`);
			await commenting(false);
			await browser.size({ width: 1100, height: 800, phone: false });
			await narrowShop();
		});

		comments("keeps what was written when a phone is turned", async () => {
			const { browser } = page;
			await narrowShop();
			const kept = () =>
				browser.evaluate<string>(
					`document.querySelector('${PANE} [data-browser-comments]')?.textContent ?? "none"`,
				);
			const written = () => browser.evaluate<string>(`document.querySelector('${CARD} textarea')?.value ?? "none"`);
			await turn(390, 844);
			await fitted();
			await startComment();
			await comment("#hero", "Kept", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			assert.equal(await kept(), "1");
			await comment("#two", "Half writ", "foot");
			const size = await viewport("owner");
			const found: string[][] = [];
			await turn(844, 390);
			found.push([await kept(), await written()]);
			await shot("comment-turned");
			await turn(390, 844);
			found.push([await kept(), await written()]);
			await turn(1100, 800, false);
			found.push([await kept(), await written()]);
			await turn(390, 844, false);
			found.push([await kept(), await written()]);
			assert.deepEqual(found, Array(4).fill(["1", "Half writ"]));
			// Still commenting, on the page as it was: its size and its pins are there.
			await commenting(true);
			assert.deepEqual(await viewport("owner"), size);
			await count("[data-browser-pin]", 2);
			await browser.click(`${CARD} textarea`);
			await write("ten");
			await browser.click(`${CARD} [data-browser-send]`);
			const { text } = await inChat("Half written");
			assert.match(text, /Kept/);
			await gone(`${PANE} [data-browser-comments]`);
			await commenting(false);
			await turn(1100, 800, false);
			assert.equal(await kept(), "none");
			await narrowShop();
		});

		comments("gives the page its room again when a phone is turned while comments are sent", async () => {
			const { browser } = page;
			await narrowShop();
			await turn(390, 844);
			await fitted();
			/** Writes one, sends it, and turns the phone before its picture is up. */
			const sendAndTurn = async (text: string, width: number, height: number) => {
				await startComment();
				await comment("#hero", text, "foot");
				await browser.evaluate(`void (window.realSend = XMLHttpRequest.prototype.send,
					XMLHttpRequest.prototype.send = function (...all) {
						window.picture = { goes: () => realSend.apply(this, all), fails: () => this.dispatchEvent(new ProgressEvent("error")) };
					})`);
				await browser.click(`${CARD} [data-browser-send]`);
				await browser.wait("window.picture !== undefined");
				const size = await viewport("owner");
				await turn(width, height);
				// The new panel had an answer or more, and the page is still as the picture has it.
				await sleep(500);
				assert.deepEqual(await viewport("owner"), size);
				await browser.evaluate("void (XMLHttpRequest.prototype.send = realSend)");
			};
			await sendAndTurn("Sent halfway round", 844, 390);
			await browser.evaluate("void (picture.goes(), delete window.picture)");
			await inChat("Sent halfway round");
			await commenting(false);
			await fitted();
			await shot("sent-turned");
			// One that failed is still being commented on: the page has its room once that ends.
			await sendAndTurn("Not sent halfway round", 390, 844);
			await browser.evaluate("void (picture.fails(), delete window.picture)");
			await failure(/Not sent/);
			await commenting(true);
			await count("[data-browser-pin]", 1);
			await browser.click(`${PANE} [data-browser-comment]`);
			await commenting(false);
			await fitted();
			await browser.click(`${PANE} [data-browser-comments]`);
			await browser.click("[data-browser-remove='1']");
			await gone(`${PANE} [data-browser-comments]`);
			await browser.size({ width: 1100, height: 800, phone: false });
			await narrowShop();
		});

		comments("a failed send and the card do not cover each other", async () => {
			const { browser } = page;
			await narrowShop();
			await browser.size({ width: 1400, height: 960, phone: false });
			await browser.wait(`document.querySelector('${PANE}').offsetWidth > 416`);
			await fitted();
			await inPage(
				`(() => { for (const [id, at] of [["low", "bottom:90px"], ["high", "top:10px"], ["mid", "top:45%"]]) {
					const e = document.createElement("div");
					e.id = id;
					e.style.cssText = "position:fixed;left:20px;width:80px;height:30px;background:teal;" + at;
					document.body.append(e);
				} })()`,
				"owner",
			);
			await startComment();
			await browser.evaluate(`void (window.realSend = XMLHttpRequest.prototype.send,
				XMLHttpRequest.prototype.send = function () { queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error"))); })`);
			await comment("#hero", "Not yet");
			await browser.click(`${CARD} [data-browser-send]`);
			await failure(/Not sent/);
			await browser.evaluate("void (XMLHttpRequest.prototype.send = realSend)");
			/** How many pixels of the notice's height and the card's are the same, and how much of the notice is outside. */
			const covered = () =>
				browser.evaluate<{ shared: number; outside: number }>(`(() => {
					const card = document.querySelector('${CARD}').getBoundingClientRect();
					const says = document.querySelector('${PANE} [data-browser-error]').parentElement;
					const notice = says.getBoundingClientRect();
					const stage = document.querySelector('${CARD}').parentElement.getBoundingClientRect();
					return {
						shared: Math.max(0, Math.min(card.bottom, notice.bottom) - Math.max(card.top, notice.top)),
						outside: Math.max(0, stage.top - notice.top, notice.bottom - stage.bottom),
					};
				})()`);
			const found: Record<string, unknown> = {};
			for (const where of ["low", "high", "mid"]) {
				await press(...(await middleOf(`#${where}`, "owner")), await viewport("owner"));
				await card("beside");
				await shot(`not-sent-${where}`);
				found[where] = await covered();
				// A reason of many lines keeps to its room too.
				const says = `document.querySelector('${PANE} [data-browser-error]')`;
				await browser.evaluate(
					`void (window.short = ${says}.firstChild.data, ${says}.firstChild.data = "Too long. ".repeat(200))`,
				);
				await sleep(300);
				found[`${where}, long`] = await covered();
				await browser.evaluate(`void (${says}.firstChild.data = short)`);
				await browser.click(`${CARD} [data-browser-discard]`);
				await gone(CARD);
			}
			const none = { shared: 0, outside: 0 };
			assert.deepEqual(found, Object.fromEntries(Object.keys(found).map((where) => [where, none])));
			// In a low stage the card has less room instead.
			await browser.size({ width: 1400, height: 330, phone: false });
			// The notice lies on the pin here.
			await browser.evaluate(`document.querySelector('${PANE} [data-browser-pin="1"]').click()`);
			await browser.wait(`document.querySelector('${CARD}')?.dataset.browserCard === "foot"`);
			await still(page.browser);
			await shot("not-sent-lowest");
			assert.deepEqual(await covered(), none);
			await browser.click(`${CARD} [data-browser-discard]`);
			await browser.click(`${FOOT} [data-browser-send]`);
			await inChat("Not yet");
			await narrowShop();
		});

		comments("sends nothing once the chat is not the owner's alone any more", async () => {
			const { browser } = page;
			await narrowShop();
			await startComment();
			await comment("#hero", "For Pi alone", "foot");
			await browser.click(`${CARD} [data-browser-add]`);
			await gone(CARD);
			await person(page.server, { name: "Guest", in: [session] }, context);
			await shown("refused");
			await browser.click(`${FOOT} [data-browser-send]`);
			await failure(/Not sent.*yours alone/);
			await browser.wait(`document.querySelector('${PANE} [data-browser-comments]').textContent === "1"`);
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[aria-label="Conversation"]').innerText.includes("For Pi alone")`,
				),
				false,
			);
			await shot("not-sent-shared-narrow");
		});

		it("hit no error", async () => {
			assert.deepEqual(serverErrors(page.server), []);
			assert.deepEqual(page.server.pageErrors, []);
		});
	});
}

// All at once: they mostly wait, and the check has to end in time also on a busy machine.
describe("Browser", { concurrency: LOOKS.length * PARTS.length }, () => {
	for (const colorScheme of LOOKS) for (const part of PARTS) look(colorScheme, part);
});
