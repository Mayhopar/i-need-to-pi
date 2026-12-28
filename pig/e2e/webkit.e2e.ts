// The canvas in WebKit, the engine of Pi's Mac app and of Safari: every way a hand works a board. Chrome says nothing about
// it: WebKit runs no listener in a frame that may not run scripts, so a board once took no press and no pinch there while
// each test in Chrome was green; and it reports a pinch as events of its own, which it loses between two documents.
//
// Needs a Mac with `swiftc` (`webkit.swift` is the window), and Pi Roam and a Chromium as `page.e2e.ts` does:
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 pig/e2e/webkit.e2e.ts

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, ids, type OpenedPage, openPage, owner, SHOTS } from "@earendil-works/pi-roam/v1/testing";

const BUNDLE = ["facelift", "framelift", "tasks", "graph", "pig"].map((name) =>
	join(import.meta.dirname, "../..", name),
);
const PLAIN = `document.querySelector('[data-pig-pane] iframe').contentWindow`;
const FIRST = `${PLAIN}.document.querySelector('.surface iframe')`;

type Point = readonly [x: number, y: number];
type Keys = { readonly ctrl?: boolean; readonly cmd?: boolean };

const box =
	'<div title="Box" style="position:absolute;left:40px;top:40px;width:120px;height:80px;background-color:red"></div>';
const words = '<span title="Words" style="position:absolute;left:40px;top:200px;font-size:20px">Hello</span>';
const board = (inside: string, more = "") =>
	`<div title="Board" ${more}style="position:relative;width:640px;height:480px;background-color:white">${inside}</div>`;

describe("Pig in WebKit", { skip: BROWSER_SKIP || (process.platform !== "darwin" && "only on a Mac") }, () => {
	let page: OpenedPage;
	let folder: string;
	let chat: string;
	let window: ChildProcess;
	const answers: unknown[] = [];
	const waiting: ((answer: unknown) => void)[] = [];

	const answer = () =>
		answers.length > 0 ? Promise.resolve(answers.shift()) : new Promise((resolve) => waiting.push(resolve));
	const ask = async (what: Readonly<Record<string, unknown>>) => {
		window.stdin?.write(`${JSON.stringify(what)}\n`);
		const said = await answer();
		assert.ok((said as { error?: string } | null)?.error === undefined, JSON.stringify(said));
		return said;
	};
	const run = <T>(value: string) => ask({ do: "run", code: `return ${value}` }) as Promise<T>;
	const until = async (value: string, what = value) => {
		for (let turn = 0; turn < 200; turn++) {
			if (await run<boolean>(`!!(() => { try { return ${value} } catch { return false } })()`)) return;
			await sleep(50);
		}
		await ask({ do: "shot", path: join(SHOTS, "pig-webkit-failed.png") });
		assert.fail(`not in 10 s: ${what}`);
	};

	const design = () => join(folder, "designs", "Pinch.html");
	const written = async (has: RegExp) => {
		let html = "";
		for (let turn = 0; turn < 100; turn++) {
			html = await readFile(design(), "utf8");
			if (has.test(html)) return html;
			await sleep(50);
		}
		return assert.fail(`${has} is not in the file: ${html}`);
	};

	/** What a person sees of the canvas: the zoom it says, and where the board is in the window and how large. */
	const seen = () =>
		run<{ zoom: number; x: number; y: number; scale: number; selected: number; page: number }>(`(() => {
			const frame = document.querySelector('[data-pig-pane] iframe').getBoundingClientRect();
			const at = ${FIRST}.getBoundingClientRect();
			return {
				zoom: parseInt(${PLAIN}.document.querySelector('[data-action=zoom]').textContent),
				x: frame.x + at.x, y: frame.y + at.y, scale: at.width / ${FIRST}.offsetWidth,
				selected: ${PLAIN}.document.querySelectorAll('[data-testid=selection]').length,
				page: visualViewport.scale,
			};
		})()`);
	/** A point of the board, in the window. */
	const on = async (x: number, y: number): Promise<Point> => {
		const now = await seen();
		return [now.x + x * now.scale, now.y + y * now.scale];
	};
	/** The middle of a part of plain's page, in the window. */
	const part = (selector: string) =>
		run<Point>(`(() => {
			const frame = document.querySelector('[data-pig-pane] iframe').getBoundingClientRect();
			const at = ${PLAIN}.document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
			return [frame.x + at.x + at.width / 2, frame.y + at.y + at.height / 2];
		})()`);
	const frames = () => sleep(120);

	/** A pinch as a touchpad makes it: `by` 0.5 is half as large again, in small steps. */
	const pinch = async ([x, y]: Point, by: number, steps = 10) => {
		await ask({ do: "move", x, y });
		await ask({ do: "pinch", x, y, phase: "began" });
		for (let step = 0; step < steps; step++) {
			await ask({ do: "pinch", x, y, by: by / steps, phase: "changed" });
			await sleep(8);
		}
		await ask({ do: "pinch", x, y, phase: "ended" });
		await frames();
	};
	const scroll = async ([x, y]: Point, dx: number, dy: number, keys: Keys = {}) => {
		await ask({ do: "scroll", x, y, dx, dy, ...keys });
		await frames();
	};
	const press = async ([x, y]: Point, times = 1) => {
		await ask({ do: "move", x, y });
		for (let count = 1; count <= times; count++) {
			await ask({ do: "down", x, y, count });
			await ask({ do: "up", x, y, count });
		}
		await frames();
	};
	const drag = async (from: Point, to: Point) => {
		await ask({ do: "move", x: from[0], y: from[1] });
		await ask({ do: "down", x: from[0], y: from[1], count: 1 });
		for (let step = 1; step <= 8; step++) {
			await ask({
				do: "drag",
				x: from[0] + ((to[0] - from[0]) * step) / 8,
				y: from[1] + ((to[1] - from[1]) * step) / 8,
				count: 1,
			});
			await sleep(16);
		}
		await ask({ do: "up", x: to[0], y: to[1], count: 1 });
		await frames();
	};
	const type = async (key: string, code: number) => {
		await ask({ do: "key", key, code });
		await frames();
	};

	/** Pinches in and out at a point: the canvas zooms, the page around it doesn't, and what is under the fingers stays there. */
	const zooms = async (where: () => Promise<Point>, what: string) => {
		for (const by of [0.4, -0.4]) {
			const at = await where();
			const was = await seen();
			await pinch(at, by);
			const now = await seen();
			assert.ok(
				by > 0 ? now.zoom > was.zoom * 1.2 : now.zoom < was.zoom * 0.8,
				`${what}: ${was.zoom} to ${now.zoom} %`,
			);
			assert.equal(now.page, 1, `${what}: Pi's page was zoomed`);
			for (const [axis, point] of [
				["x", at[0]],
				["y", at[1]],
			] as const) {
				const under = (each: typeof was) => (point - each[axis]) / each.scale;
				assert.ok(Math.abs(under(was) - under(now)) < 3, `${what}: it slid away, ${under(was)} to ${under(now)}`);
			}
		}
	};

	before(async () => {
		await mkdir(SHOTS, { recursive: true });
		folder = await realpath(await mkdtemp(join(tmpdir(), "pig-webkit-")));
		await mkdir(join(folder, "designs"));
		const program = join(folder, "webkit");
		execFileSync("swiftc", ["-O", join(import.meta.dirname, "webkit.swift"), "-o", program]);
		page = await openPage(
			{ plugins: BUNDLE, as: owner, viewport: { width: 1600, height: 960, phone: false } },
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
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project.workspace, name: "Pinch", input: {}, by },
				ctx,
			);
			return `/w/${pi}/${project.workspace}/${made.workspace}`;
		}, context);
		const signedIn = await page.browser.evaluate<Record<string, string>>("({ ...localStorage })");

		window = spawn(program, { stdio: ["pipe", "pipe", "ignore"] });
		createInterface({ input: window.stdout! }).on("line", (line) => {
			const { value } = JSON.parse(line) as { value?: unknown };
			const next = waiting.shift();
			if (next === undefined) answers.push(value);
			else next(value);
		});
		await answer();
		await ask({ do: "open", url: `${page.origin}/_pi-roam/signed-in` });
		await run(`Object.assign(localStorage, ${JSON.stringify(signedIn)}) && true`);
	});
	beforeEach(async () => {
		await writeFile(design(), board(box + words));
		await ask({
			do: "open",
			url: `${page.origin}${chat}/-/~side/forktheseguys.pig.pane/Pinch.html?app=pi.coding.app`,
		});
		await until(`${FIRST}.contentDocument.querySelector('[title=Box]')`, "the design on the canvas");
		await sleep(400);
	});
	after(async () => {
		window?.stdin?.end();
		try {
			await page?.close(context);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	});

	it("zooms with a pinch wherever the fingers are on the canvas", async () => {
		await zooms(() => on(320, 240), "on a board");
		await zooms(() => on(100, 80), "on a layer");
		await zooms(() => on(-20, 240), "beside the board");
		await zooms(() => part(".board-name"), "on the board's name");
		await press(await on(100, 80));
		assert.equal((await seen()).selected, 1);
		await zooms(() => on(100, 80), "on the selected layer");
		await zooms(() => part(".gestures [data-handle]"), "on its handle");
		await ask({ do: "shot", path: join(SHOTS, "pig-webkit.png") });
	});

	it("zooms with a pinch after the agent's version landed, after Undo, with the hand, and while text is typed", async () => {
		await writeFile(design(), board(box.replace("red", "blue") + words) + board("", 'x="800" y="0" '));
		await until(`${FIRST}.contentDocument.querySelector('[title=Box]').style.backgroundColor === "blue"`);
		await zooms(() => on(320, 240), "after a landing");
		await run(`${PLAIN}.document.querySelector('[data-action=undo]').click()`);
		await until(`${FIRST}.contentDocument.querySelector('[title=Box]').style.backgroundColor === "red"`);
		await zooms(() => on(320, 240), "after Undo");
		await run(`${PLAIN}.document.querySelector('[data-action=Hand]').click()`);
		await zooms(() => on(320, 240), "with the hand");
		await run(`${PLAIN}.document.querySelector('[data-action=Select]').click()`);
		await press(await on(60, 214), 2);
		await until(`${FIRST}.contentDocument.querySelector('[contenteditable]')`, "text being typed");
		await zooms(() => on(320, 240), "while text is typed");
	});

	it("zooms as far as the fingers go, on whatever comes to lie under them", async () => {
		// The box is selected: out, its handles close in on the pointer until they cover it; in, they leave it again.
		await press(await on(100, 80));
		for (const by of [-0.9, -0.6, 1.4, -0.7, 1.2]) {
			const at = await on(100, 80);
			const was = await seen();
			await pinch(at, by, 14);
			const right = was.scale * (1 + by / 14) ** 14;
			const now = await seen();
			assert.ok(Math.abs(now.scale / right - 1) < 0.01, `${by}: ${was.scale} to ${now.scale}, not ${right}`);
		}
		// On a board and beside it by turns, from the first one on.
		await run(`${PLAIN}.document.querySelector('[data-action=fit]').click()`);
		for (const [turn, by] of [-0.2, -0.2, -0.2, 0.2, 0.2, 0.2].entries()) {
			const at = await (turn % 2 === 0 ? on(320, 240) : on(-15, 200));
			const was = await seen();
			await pinch(at, by);
			const right = was.scale * (1 + by / 10) ** 10;
			assert.ok(Math.abs((await seen()).scale / right - 1) < 0.01, `turn ${turn}`);
		}
	});

	it("moves with two fingers, and zooms with a wheel and Ctrl or Cmd", async () => {
		const at = await on(320, 240);
		const was = await seen();
		await scroll(at, -30, -50);
		const moved = await seen();
		assert.deepEqual([Math.round(moved.x - was.x), Math.round(moved.y - was.y), moved.zoom], [-30, -50, was.zoom]);
		await scroll(at, 0, 20, { ctrl: true });
		assert.ok((await seen()).zoom > was.zoom);
		await scroll(at, 0, -20, { cmd: true });
		assert.ok(Math.abs((await seen()).zoom - was.zoom) <= 1);
	});

	it("selects, moves, sizes and types on a board, into the file", async () => {
		await press(await on(100, 80));
		assert.equal((await seen()).selected, 1);
		await drag(await on(100, 80), await on(200, 180));
		await written(/title="Box" style="position:absolute;left:1[34]\dpx;top:1[34]\dpx/);
		await drag(await part(".gestures [data-handle=se]"), await on(400, 300));
		await written(/title="Box"[^>]*width:2[56]\d(\.\d+)?px/);
		await press(await on(600, 460));
		await press(await on(60, 214), 2);
		await until(`${FIRST}.contentDocument.querySelector('[contenteditable]')`, "text being typed");
		await type("P", 35);
		await type("i", 34);
		// Pressing Pi beside the canvas ends the typing too.
		await press(await part(".rail"));
		await written(/>HelloPi<\/span>/);
		await press(await on(60, 214), 2);
		await until(`${FIRST}.contentDocument.querySelector('[contenteditable]')`, "text being typed again");
		await type("g", 5);
		await type("\r", 36);
		await written(/>HelloPig<\/span>/);
		await zooms(() => on(320, 240), "after typing");
	});

	it("runs nothing a board holds", async () => {
		await run(`(() => {
			window.heard = [];
			for (const each of [window, ${PLAIN}, ${FIRST}.contentWindow]) each.ran = (what) => window.heard.push(what);
			${FIRST}.contentWindow.ran("the test itself");
			const { contentDocument: board } = ${FIRST};
			const script = board.createElement("script");
			script.textContent = "ran('script')";
			board.body.append(script);
			board.body.insertAdjacentHTML("beforeend",
				'<img src="x:" onerror="ran(1)"><div id="on" onclick="ran(2)"></div><a id="to" href="javascript:ran(3)">a</a>' +
				'<iframe srcdoc="<script>parent.ran(4)</scr' + 'ipt>"></iframe><svg onload="ran(5)"></svg>');
			for (const id of ["on", "to"]) board.getElementById(id).click();
			return true;
		})()`);
		await sleep(500);
		assert.deepEqual(await run("window.heard"), ["the test itself"]);
	});
});
