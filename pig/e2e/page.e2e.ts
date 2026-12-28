// The panel in a real page: Pi Roam's own test server and headless Chromium, a chat that works in a folder of its own, a
// person with a mouse and a keyboard, and an "agent" who writes the same files.
//
// Not part of `node --test pig/test/`: it needs Pi Roam installed beside the bundle (`node_modules`) and a Chromium
// (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 pig/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";

/** The bundle's plugins: its list of apps is Framelift's, and the panel stands in its look. */
const BUNDLE = ["facelift", "framelift", "tasks", "graph", "pig"].map((name) =>
	join(import.meta.dirname, "../..", name),
);
const PANE = "[data-pig-pane]";
const FRAME = `${PANE} iframe`;
/** The window plain runs in, and the board's document in it. */
const PLAIN = `document.querySelector('${FRAME}').contentWindow`;
const BOARD = `${PLAIN}.document.querySelector('.surface iframe').contentDocument`;

/** The text layer being typed in. */
const EDITING = `${BOARD}.querySelector('[contenteditable]')`;

const board = (inside: string) =>
	`<div title="Board" style="position:relative;width:320px;height:240px;background-color:white">${inside}</div>`;
const box = (color: string) =>
	board(
		`<div title="Box" style="position:absolute;left:40px;top:40px;width:120px;height:80px;background-color:${color}"></div>`,
	);
const words = (text: string) =>
	board(`<span title="Words" style="position:absolute;left:40px;top:40px;font-size:20px">${text}</span>`);

for (const colorScheme of ["light", "dark"] as const) {
	describe(`Pig beside a chat (${colorScheme})`, { skip: BROWSER_SKIP }, () => {
		let page: OpenedPage;
		let folder: string;
		let chat: string;
		const design = (name: string) => join(folder, "designs", name);
		const onDisk = (name: string) => readFile(design(name), "utf8");
		const shot = (name: string) => page.browser.screenshot(join(SHOTS, `pig-${colorScheme}-${name}.png`));

		/** Waits until the file `name` holds what `has` says. */
		const written = async (name: string, has: (html: string) => boolean, most = 5000) => {
			for (let turn = 0; turn < most / 50; turn++) {
				const html = await onDisk(name).catch(() => "");
				if (has(html)) return html;
				await sleep(50);
			}
			assert.fail(`${name}: ${(await onDisk(name).catch(() => "no file")).slice(0, 400)}`);
		};
		/** Opens the design `name` by its address, as its tab would be after a reload. */
		const open = async (name: string) => {
			await page.open(`${chat}/-/~side/forktheseguys.pig.pane/${encodeURIComponent(name)}?app=pi.coding.app`);
			await page.browser.wait(`${PLAIN}?.document.querySelector('.surface iframe') !== null`);
			// Pi puts the cursor into the chat's message once the chat is there, which would end what is typed in the design.
			await page.browser.wait(`document.activeElement?.getAttribute("aria-label") === "Message"`);
		};
		const boxColor = `${BOARD}.querySelector('[title=Box]')?.style.backgroundColor`;
		/** A point of the board, in the page. */
		const at = (x: number, y: number) =>
			page.browser.evaluate<{ x: number; y: number }>(`(() => {
				const frame = document.querySelector('${FRAME}').getBoundingClientRect();
				const board = ${PLAIN}.document.querySelector('.surface iframe').getBoundingClientRect();
				const scale = board.width / ${PLAIN}.document.querySelector('.surface iframe').offsetWidth;
				return { x: frame.x + board.x + ${x} * scale, y: frame.y + board.y + ${y} * scale };
			})()`);
		const mouse = async (
			type: "mousePressed" | "mouseReleased" | "mouseMoved",
			x: number,
			y: number,
			clickCount = 1,
		) => {
			const point = await at(x, y);
			await page.browser.call("Input.dispatchMouseEvent", {
				type,
				...point,
				button: "left",
				buttons: type === "mouseReleased" ? 0 : 1,
				clickCount: type === "mouseMoved" ? 0 : clickCount,
			});
		};
		const press = async (key: string, code: string, modifiers = 0, text?: string) => {
			const common = { key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
			await page.browser.call("Input.dispatchKeyEvent", {
				type: text === undefined ? "rawKeyDown" : "keyDown",
				text,
				...common,
			});
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...common });
		};
		/** Selects the box and duplicates it, with the keyboard. */
		const duplicate = async () => {
			await mouse("mousePressed", 60, 60);
			await mouse("mouseReleased", 60, 60);
			await press("d", "KeyD", process.platform === "darwin" ? 4 : 2);
		};
		const boxes = (html: string) => html.split('title="Box"').length - 1;
		/** Opens the text layer for typing with a double press, and types `text` at its end. */
		const editWords = async (text: string) => {
			for (const count of [1, 2]) {
				await mouse("mousePressed", 60, 50, count);
				await mouse("mouseReleased", 60, 50, count);
			}
			await page.browser.wait(`${EDITING} !== null`);
			await page.browser.call("Input.insertText", { text });
		};
		/** Takes the page's connection to Pi away, or gives it back. */
		const away = async (now: boolean) => {
			await page.browser.call("Network.enable");
			await page.browser.call("Network.emulateNetworkConditions", {
				offline: now,
				latency: 0,
				downloadThroughput: -1,
				uploadThroughput: -1,
			});
			if (!now) return;
			// The connection that is open stays open in Chrome: Pi ends it, and the page can't make another.
			const tokens = await page.browser.evaluate<string[]>("Object.values(localStorage)");
			const signIn = await page.server.host.root(async (ctx) => {
				const signIns = await ctx.get(SignIns, {});
				for (const token of tokens) {
					const who = await signIns.verify(token, ctx).catch(() => null);
					if (who?.kind === "person" && who.signIn !== undefined) return who.signIn;
				}
				return assert.fail("no sign-in on the page");
			}, context);
			(await page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
		};
		/** Whether the part of plain's page is within its window from side to side. */
		const inSight = (part: string) =>
			page.browser.evaluate<boolean>(`(() => {
				const { left, right } = ${PLAIN}.document.querySelector('${part}').getBoundingClientRect();
				return left >= 0 && right <= ${PLAIN}.innerWidth;
			})()`);
		const undo = () => page.browser.evaluate(`${PLAIN}.document.querySelector('[data-action=undo]').click()`);

		before(async () => {
			await mkdir(SHOTS, { recursive: true });
			folder = await realpath(await mkdtemp(join(tmpdir(), "pig-pane-")));
			page = await openPage(
				{
					plugins: [...BUNDLE, TEST_MODEL_PROVIDER],
					as: owner,
					viewport: { width: 1600, height: 960, phone: false },
					colorScheme,
				},
				context,
			);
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
					{ workspace: project.workspace, by: page.as, script: ["Here."] },
					context,
				);
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: project.workspace,
						name: "Pricing page",
						input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by,
					},
					ctx,
				);
				return `/w/${pi}/${project.workspace}/${made.workspace}`;
			}, context);
		});
		after(async () => {
			try {
				await page?.close(context);
			} finally {
				await rm(folder, { recursive: true, force: true });
			}
		});

		it("stands among the bundle's apps, and makes the first design", async () => {
			const { browser } = page;
			await page.open(`${chat}?app=pi.coding.app`);
			await browser.click("[data-frame-panel-toggle]");
			const item = `[...document.querySelectorAll('[data-frame-apps] *')].filter((e) => e.textContent.trim() === "Pig").at(-1)`;
			await browser.wait(`${item} !== undefined`);
			const order = await browser.evaluate<string>(`document.querySelector('[data-frame-apps]').textContent`);
			assert.match(order, /Tasks.*Agent Graph.*Pig/s);
			await browser.evaluate(`${item}.setAttribute("data-test-pig", "")`);
			assert.equal(await browser.evaluate(`${item}.closest("button").querySelector("svg image") !== null`), true);
			await browser.click("[data-test-pig]");
			await browser.wait(`document.querySelector('${PANE} [data-pig-empty]') !== null`);
			// The pig's two pictures are there, and awake for good where less motion is asked for.
			await browser.wait(
				`[...document.querySelectorAll('${PANE} img')].filter((each) => each.complete && each.naturalWidth > 0).length === 2`,
			);
			const motion = (reduced: boolean) =>
				browser.call("Emulation.setEmulatedMedia", {
					features: [
						{ name: "prefers-color-scheme", value: colorScheme },
						{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" },
					],
				});
			const eyes = `getComputedStyle(document.querySelectorAll('${PANE} img')[1])`;
			assert.notEqual(await browser.evaluate(`${eyes}.animationName`), "none");
			await motion(true);
			assert.deepEqual(await browser.evaluate(`[${eyes}.animationName, ${eyes}.opacity]`), ["none", "1"]);
			await motion(false);
			await sleep(1800);
			await shot("empty");

			await browser.click(`${PANE} [data-pig-new]`);
			await browser.type(`${PANE} [data-pig-name]`, "a/b");
			await browser.enter();
			await browser.wait(`document.querySelector('${PANE} [role=alert]')?.textContent.includes("can’t") === true`);
			await browser.escape();
			await browser.click(`${PANE} [data-pig-new]`);
			await browser.type(`${PANE} [data-pig-name]`, "Pricing");
			await browser.enter();
			await browser.wait(`${PLAIN}?.document.querySelector('.surface iframe') != null`);
			assert.match(await onDisk("Pricing.html"), /^<div title="Board"/);
			// The whole board is in sight, though it is wider than the panel.
			assert.ok(await inSight(".surface iframe"));
		});

		it("writes what is drawn into the file at once, and has no Save", async () => {
			const { browser } = page;
			await browser.evaluate(`${PLAIN}.document.querySelector('.canvas').focus()`);
			assert.equal(
				await browser.evaluate(`getComputedStyle(${PLAIN}.document.querySelector('[data-action=save]')).display`),
				"none",
			);
			await press("r", "KeyR", 0, "r");
			await mouse("mousePressed", 100, 100);
			await mouse("mouseMoved", 160, 160);
			await mouse("mouseMoved", 220, 200);
			await mouse("mouseReleased", 220, 200);
			const html = await written("Pricing.html", (now) => now.includes("Rectangle"));
			assert.match(html, /left:100px/);
			await shot("drawn");
		});

		it("has Pi's colors, in this look and the other one", async () => {
			const { browser } = page;
			/** The colors of parts of plain's page, and those of Pi's they should be. */
			const colors = () =>
				browser.evaluate<Record<string, [string, string]>>(`(() => {
					const plain = ${PLAIN};
					const of = (part, key) => plain.getComputedStyle(plain.document.querySelector(part))[key];
					const pi = (token) => {
						const probe = document.body.appendChild(document.createElement("span"));
						probe.style.color = "var(--semantic-color-" + token + ")";
						const color = getComputedStyle(probe).color;
						probe.remove();
						return color;
					};
					return {
						rail: [of(".rail", "backgroundColor"), pi("background-canvas")],
						toolbar: [of(".tools", "backgroundColor"), pi("background-canvas")],
						words: [of("header strong", "color"), pi("text-primary")],
						done: [of("[data-action=done]", "backgroundColor"), pi("background-fill-primary")],
						"done's word": [of("[data-action=done]", "color"), pi("text-on-primary-fill")],
						tool: [of(".palette [aria-pressed=true]", "backgroundColor"), pi("background-fill-secondary")],
						canvas: [of(".artboard", "backgroundColor"), pi("background-fill-secondary")],
					};
				})()`);
			/** How well the marks on the canvas stand out from a white design and from a black one, and their words from them. */
			const contrasts = () =>
				browser.evaluate<number[]>(`(() => {
					const plain = ${PLAIN};
					const light = (color, over = "white") => {
						const paint = document.createElement("canvas").getContext("2d");
						for (const each of [over, color]) {
							paint.fillStyle = "rgb(1, 2, 3)";
							paint.fillStyle = each;
							if (paint.fillStyle === "#010203") throw new Error("no color: " + each);
							paint.fillRect(0, 0, 1, 1);
						}
						const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data]
							.map((part) => part / 255)
							.map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
						return 0.2126 * r + 0.7152 * g + 0.0722 * b;
					};
					const between = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
					const marks = plain.getComputedStyle(plain.document.querySelector(".overlay")).stroke;
					const words = plain.getComputedStyle(plain.document.querySelector(".dimensions")).color;
					return [
						between(light(marks), light("white")),
						between(light(marks, "black"), light("black")),
						between(light(marks), light(words)),
					];
				})()`);
			const same = async (look: string) => {
				for (const [part, [plain, pi]] of Object.entries(await colors()))
					assert.equal(plain, pi, `${look}: ${part}`);
				const found = await contrasts();
				assert.ok(
					found.every((each) => each >= 3),
					`${look}: ${found}`,
				);
			};
			await same(colorScheme);
			const before = (await colors()).rail![0];
			const other = colorScheme === "dark" ? "light" : "dark";
			// The person's theme is changed while the design is open.
			await browser.evaluate(`document.documentElement.dataset.colorScheme = "${other}"`);
			await browser.wait(`${PLAIN}.document.documentElement.dataset.colorScheme === "${other}"`);
			await same(other);
			assert.notEqual((await colors()).rail![0], before);
			await browser.evaluate("delete document.documentElement.dataset.colorScheme");
			await browser.wait(`${PLAIN}.document.documentElement.dataset.colorScheme === "${colorScheme}"`);
		});

		it("goes back to the list, where a design the agent made appears by itself", async () => {
			const { browser } = page;
			await browser.evaluate(`${PLAIN}.document.querySelector('[data-action=done]').click()`);
			await browser.wait(`document.querySelector('${PANE} [data-pig-design="Pricing.html"]') !== null`);
			await writeFile(design("Checkout.html"), box("#245bdd"));
			await browser.wait(`document.querySelector('${PANE} [data-pig-design="Checkout.html"]') !== null`);
			const names = await browser.evaluate<string[]>(
				`[...document.querySelectorAll('${PANE} [data-pig-design]')].map((row) => row.dataset.pigDesign)`,
			);
			assert.deepEqual(names, ["Checkout.html", "Pricing.html"]);
			// The one that just came lights up, and no other.
			assert.deepEqual(
				await browser.evaluate(
					`[...document.querySelectorAll('${PANE} [data-pig-fresh]')].map((row) => row.dataset.pigDesign)`,
				),
				["Checkout.html"],
			);
			await shot("list");
			await browser.click(`${PANE} [data-pig-design="Checkout.html"]`);
			await browser.wait(`${PLAIN}?.document.querySelector('.surface iframe') != null`);
			await browser.wait(`${boxColor} === "rgb(36, 91, 221)"`);
		});

		it("shows the agent's change, and Undo puts the file back", async () => {
			await writeFile(design("two.html"), box("#245bdd"));
			await open("two.html");
			assert.equal(await page.browser.evaluate(`document.querySelector('${PANE} [data-pig-landed]')`), null);
			await writeFile(design("two.html"), box("#b00020"));
			await page.browser.wait(`${boxColor} === "rgb(176, 0, 32)"`);
			// A light goes round the canvas as it lands.
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-landed]') !== null`);
			await shot("landed");
			await undo();
			await page.browser.wait(`${boxColor} === "rgb(36, 91, 221)"`);
			await written("two.html", (html) => html === box("#245bdd"));
		});

		it("keeps what is being typed while the file changes under it", async () => {
			await writeFile(design("words.html"), words("Hello"));
			await open("words.html");
			await editWords(" there");
			await writeFile(design("words.html"), words("Agent"));
			await sleep(1500);
			assert.equal(await page.browser.evaluate(`${EDITING}?.textContent`), "Hello there");
			await press("Enter", "Enter");
			// Mine was made on the older file, so the agent's stands and mine is one Undo behind.
			await page.browser.wait(`${BOARD}.querySelector('[title=Words]')?.textContent === "Agent"`);
			await undo();
			await written("words.html", (html) => html.includes("Hello there"));
		});

		it("keeps the last good version over a broken file, and puts it back when told", async () => {
			await writeFile(design("three.html"), box("#245bdd"));
			await open("three.html");
			await page.browser.wait(`${boxColor} === "rgb(36, 91, 221)"`);
			await writeFile(design("three.html"), "<button>Buy</button>");
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=broken]') !== null`);
			assert.match(await page.browser.text(`${PANE} [data-pig-state]`), /Unsupported element · line 1, column 1/);
			assert.equal(await page.browser.evaluate(boxColor), "rgb(36, 91, 221)");
			assert.equal(await onDisk("three.html"), "<button>Buy</button>");
			await shot("broken");
			await writeFile(design("three.html"), box("#b00020"));
			await page.browser.wait(
				`document.querySelector('${PANE} [data-pig-state]') === null && ${boxColor} === "rgb(176, 0, 32)"`,
			);
			await writeFile(design("three.html"), "<p>");
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-restore]') !== null`);
			await page.browser.click(`${PANE} [data-pig-restore]`);
			await written("three.html", (html) => html === box("#b00020"));
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state]') === null`);
		});

		it("keeps a design whose file went, and puts it back", async () => {
			await writeFile(design("four.html"), box("#245bdd"));
			await open("four.html");
			await rm(design("four.html"));
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=gone]') !== null`);
			await page.browser.click(`${PANE} [data-pig-restore]`);
			await written("four.html", (html) => html === box("#245bdd"));
		});

		it("says what is wrong with a file that never opened", async () => {
			await writeFile(design("bad.html"), "<table></table>");
			await page.open(`${chat}/-/~side/forktheseguys.pig.pane/bad.html?app=pi.coding.app`);
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=broken]') !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector('${PANE} [data-pig-restore]')`), null);
			await shot("never-opened");
			await page.browser.click(`${PANE} [data-pig-back]`);
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-design="bad.html"]') !== null`);
		});

		it("saves a picture above a megabyte, and Pi stays connected", async () => {
			const pixels = "A".repeat(2_000_000);
			const picture = `<div title="Photo" style="position:absolute;left:0px;top:0px;width:80px;height:80px;background-image:url(data:image/png;base64,${pixels})"></div>`;
			await writeFile(design("five.html"), board(picture));
			await open("five.html");
			// Twice as large by one step of the person's: the layer duplicated.
			await mouse("mousePressed", 40, 40);
			await mouse("mouseReleased", 40, 40);
			await press("d", "KeyD", process.platform === "darwin" ? 4 : 2);
			const html = await written("five.html", (now) => now.length > 4_000_000);
			assert.equal(html.split(pixels).length, 3);
			await writeFile(design("five.html"), box("#b00020"));
			await page.browser.wait(`${boxColor} === "rgb(176, 0, 32)"`);
		});

		it("saves a change made right before Done, and keeps the design open beside a narrow chat", async () => {
			await writeFile(design("six.html"), box("#245bdd"));
			await open("six.html");
			await mouse("mousePressed", 60, 60);
			await mouse("mouseReleased", 60, 60);
			await page.browser.evaluate(`(() => {
				const w = ${PLAIN};
				w.document.querySelector('.canvas').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
				w.document.querySelector('[data-action=done]').click();
			})()`);
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-design="six.html"]') !== null`);
			assert.ok(!(await onDisk("six.html")).includes("Box"));
			await open("Checkout.html");
			await page.browser.size({ width: 1100, height: 800, phone: false });
			// As narrow as a panel gets beside a chat: the way back and every tool are in sight.
			assert.ok(
				(await page.browser.evaluate<number>(`document.querySelector('${FRAME}').getBoundingClientRect().width`)) <
					330,
			);
			for (const part of ["[data-action=done]", ".tools"]) assert.ok(await inSight(part), part);
			await shot("narrow");
			await page.browser.size({ width: 1600, height: 960, phone: false });
		});

		it("goes on after the panel was moved", async () => {
			await writeFile(design("seven.html"), box("#245bdd"));
			await open("seven.html");
			// A panel moved to another place in the page loads its frame anew.
			await page.browser.evaluate(`(() => { ${PLAIN}.old = true; ${PLAIN}.location.reload(); })()`);
			await page.browser.wait(`${PLAIN}.old === undefined && ${boxColor} === "rgb(36, 91, 221)"`);
			await duplicate();
			await written("seven.html", (html) => boxes(html) === 2);
		});

		it("says so while Pi is away, and saves once it is back", async () => {
			await writeFile(design("eight.html"), box("#245bdd"));
			await open("eight.html");
			await away(true);
			try {
				await duplicate();
				await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=unsaved]') !== null`);
				assert.equal(boxes(await onDisk("eight.html")), 1);
				await shot("unsaved");
				await duplicate();
			} finally {
				await away(false);
			}
			await written("eight.html", (html) => boxes(html) === 3, 30_000);
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state]') === null`);
			// Not taken for the agent's change: one Undo takes back my last one alone.
			await undo();
			await written("eight.html", (html) => boxes(html) === 2);
		});

		it("brings back a change that wasn't saved when the panel was closed", async () => {
			await writeFile(design("nine.html"), box("#245bdd"));
			await open("nine.html");
			await away(true);
			try {
				await duplicate();
				await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=unsaved]') !== null`);
				await page.browser.click('[data-pane-close="side:forktheseguys.pig.pane"]');
				await page.browser.wait(`document.querySelector('${PANE}') === null`);
			} finally {
				await away(false);
			}
			assert.equal(boxes(await onDisk("nine.html")), 1);
			await open("nine.html");
			await written("nine.html", (html) => boxes(html) === 2, 30_000);
		});

		it("doesn't leave with my change behind the agent's before it said so", async () => {
			await writeFile(design("ten.html"), words("Hello"));
			await open("ten.html");
			await editWords(" there");
			await writeFile(design("ten.html"), words("Agent"));
			await sleep(800);
			const done = await page.browser.evaluate<{ x: number; y: number }>(`(() => {
				const frame = document.querySelector('${FRAME}').getBoundingClientRect();
				const done = ${PLAIN}.document.querySelector('[data-action=done]').getBoundingClientRect();
				return { x: frame.x + done.x + done.width / 2, y: frame.y + done.y + done.height / 2 };
			})()`);
			const pressDone = async () => {
				for (const type of ["mousePressed", "mouseReleased"])
					await page.browser.call("Input.dispatchMouseEvent", { type, ...done, button: "left", clickCount: 1 });
			};
			await pressDone();
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state=both]') !== null`);
			assert.equal(await page.browser.evaluate(`${BOARD}.querySelector('[title=Words]').textContent`), "Agent");
			await shot("both");
			await undo();
			await written("ten.html", (html) => html.includes("Hello there"));
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-state]') === null`);
			await pressDone();
			await page.browser.wait(`document.querySelector('${PANE} [data-pig-design="ten.html"]') !== null`);
		});

		it("hit no error", async () => {
			assert.deepEqual(page.server.errors, []);
			assert.deepEqual(page.server.pageErrors, []);
		});
	});
}

describe("Pig for someone who may only read", { skip: BROWSER_SKIP }, () => {
	it("says what to ask for instead of the list", async () => {
		const folder = await realpath(await mkdtemp(join(tmpdir(), "pig-read-")));
		await mkdir(join(folder, "designs"));
		await writeFile(join(folder, "designs/secret.html"), box("#245bdd"));
		let chat = "";
		const page = await openPage(
			{
				plugins: [...BUNDLE, TEST_MODEL_PROVIDER],
				as: async (server) => {
					const by = await owner(server, context);
					const session = await server.host.root(async (ctx) => {
						const things = await ctx.get(Things, {});
						const device = await ctx.get(OneThing, { kind: ThisDevice.name });
						const machine = (await until(device.thing, (id) => !!id, within("this device", ctx))) as MachineId;
						const pi = await things.pi({}, ctx);
						const made = await makeWorkspace(
							things,
							SessionWorkspace,
							{
								workspace: pi,
								name: "Theirs",
								input: {
									model: null,
									location: { kind: "folder", location: { machine, folder: ids.folder(folder) } },
								},
								by: { kind: "person", person: by.person },
							},
							ctx,
						);
						chat = `/w/${pi}/${made.workspace}`;
						return sessionOf(made.workspace);
					}, context);
					return person(server, { name: "Reader", in: [session], role: "viewer" }, context);
				},
				viewport: { width: 1600, height: 960, phone: false },
			},
			context,
		);
		try {
			await page.open(`${chat}/-/~side/forktheseguys.pig.pane?app=pi.coding.app`);
			await page.browser.wait(`document.querySelector('${PANE}')?.textContent.includes("Use access") === true`);
			assert.ok(!(await page.browser.text(PANE)).includes("secret"));
			await page.browser.screenshot(join(SHOTS, "pig-reader.png"));
		} finally {
			await page.close(context);
			await rm(folder, { recursive: true, force: true });
		}
	});
});
