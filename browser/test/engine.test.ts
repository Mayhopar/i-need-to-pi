// The engine in a real Chromium, against a page served here.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BrowserEngine } from "../engine.ts";
import type { BrowserContext } from "../playwright.ts";
import type { BrowserState, Command, Scope } from "../protocol.ts";
import { testChromium } from "./kit.ts";

const chromium = await testChromium();

async function fixture(t: TestContext, idle?: number) {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-browser-"));
	const folder = join(root, "project");
	await mkdir(folder);
	const engine = new BrowserEngine(join(root, "profiles"), () => chromium, idle);
	const server = createServer((req, res) => {
		if (req.url === "/animated") {
			res.writeHead(200, { "content-type": "text/html" });
			res.end(`<!doctype html><p id="n" style="font-size:80px">0</p>
				<script>let n = 0; setInterval(() => { document.querySelector("#n").textContent = ++n; }, 50)</script>`);
			return;
		}
		if (req.url === "/never") return;
		if (req.url === "/file") {
			res.writeHead(200, { "content-disposition": "attachment; filename=demo.txt" });
			res.end("from Chromium");
			return;
		}
		res.writeHead(200, { "content-type": "text/html" });
		res.end(`<!doctype html><title>Browser test</title>
			<style>body{height:2500px}#button{display:block;color:rgb(10,20,30);width:100px;height:40px}</style>
			<button id="button" onclick="this.textContent='Done'">Start</button>
			<input id="text"><input type="file" id="file"><a href="/file" download>Download</a>
			<script>console.log('loaded')</script>`);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	t.after(async () => {
		await engine.close();
		server.closeAllConnections();
		server.close();
		await rm(root, { recursive: true, force: true });
	});
	const address = server.address();
	assert(address && typeof address !== "string");
	const url = `http://127.0.0.1:${address.port}/`;
	const scope = { folder, conversation: "main", project: "project", agent: true };
	const run = (command: Command, override?: Partial<Scope>) => engine.run({ ...scope, ...override }, command);
	const human = (command: Command) => run(command, { agent: false });
	const state = async (since?: number) => (await human({ action: "state", since })).state!;
	const evaluate = async (script: string) => (await run({ action: "evaluate", script })).result;
	return { url, run, human, evaluate, state, engine, folder, root };
}

async function until(state: () => Promise<BrowserState>, matches: (snapshot: BrowserState) => boolean) {
	const deadline = Date.now() + 5000;
	do {
		const snapshot = await state();
		if (matches(snapshot)) return snapshot;
		await delay(30);
	} while (Date.now() < deadline);
	assert.fail("Timed out waiting for browser state");
}

test("new tabs share one relaunch after Chromium crashes", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { run } = await fixture(t);
	await run({ action: "new" });
	const context = await launch.mock.calls[0].result;
	assert(context);
	const session = await context.newCDPSession(context.pages()[0]);
	const closed = context.waitForEvent("close");
	await session.send("Browser.crash").catch(() => {});
	await closed;

	await run({ action: "new" });
	await run({ action: "new" });
	assert.equal(launch.mock.callCount(), 2);
	const state = (await run({ action: "tabs" })).result as BrowserState;
	assert.equal(state.tabs.length, 2);
});

test("pane measurements resize automatic tabs without taking over or replacing an agent's viewport", async (t) => {
	const { human, run, evaluate } = await fixture(t);
	const pane = { width: 509, height: 714 };
	const first = (await human({ action: "state", pane })).state!;
	assert.equal(first.control, "idle");
	assert.deepEqual(await evaluate("[innerWidth, innerHeight]"), [509, 714]);
	await run({ action: "resize", width: 375, height: 720 });
	const fixed = (await human({ action: "state", pane })).state!;
	assert.equal(fixed.fitPane, false);
	assert.deepEqual(await evaluate("[innerWidth, innerHeight]"), [375, 720]);
	await run({ action: "new" });
	assert.deepEqual((await human({ action: "state", pane })).state!.viewport, pane);
	await run({ action: "switch", tab: first.active });
	assert.equal((await human({ action: "state", pane })).state!.fitPane, false);
});

test("Chromium renders revisioned JPEG frames, accepts input and captures matching DOM, style and region data", async (t) => {
	const { url, run, human, state, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const initial = await until(state, (s) => !!s.frame);
	assert.match(initial.frame!, /^\/9j\//);
	assert.equal(initial.tabs[0].title, "Browser test");
	const after = await state(initial.revision);
	assert.equal(Boolean(after.frame), after.revision !== initial.revision);
	assert.match(String((await run({ action: "read" })).result), /Start/);
	await run({ action: "mouse", event: "click", x: 20, y: 20 });
	assert.equal(await evaluate("document.querySelector('#button').textContent"), "Done");
	await run({ action: "fill", selector: "#text", text: "abc" });
	await run({ action: "key", key: "ArrowLeft" });
	await run({ action: "type", text: "!" });
	assert.equal(await evaluate("document.querySelector('#text').value"), "ab!c");
	await run({ action: "resize", width: 375, height: 720 });
	assert.deepEqual(await evaluate("Promise.resolve([innerWidth,innerHeight])"), [375, 720]);
	await run({ action: "scroll", dx: 0, dy: 200 });
	await until(state, (s) => s.revision > initial.revision && s.scroll?.y === 200);
	await evaluate("scrollTo(0,0)");
	await until(state, (s) => s.scroll?.y === 0);
	assert.match((await run({ action: "screenshot" })).screenshot!, /^\/9j\//);
	const { annotation } = await human({ action: "annotate", x: 20, y: 20 });
	assert.match(annotation!.element!, /#button/);
	assert.equal(annotation!.styles!.color, "rgb(10, 20, 30)");
	assert.equal(annotation!.region.width, 100);
	assert.deepEqual(annotation!.viewport, { width: 375, height: 720 });
	assert.match(annotation!.screenshot, /^\/9j\//);
	const region = { x: 11, y: 15, width: 104, height: 67 };
	assert.deepEqual((await human({ action: "annotate", ...region })).annotation!.region, region);
});

test("project authentication persists, tabs are conversation-scoped and other profiles stay isolated", async (t) => {
	const { url, engine, state, run, evaluate } = await fixture(t);
	await run({ action: "new", url });
	const first = await state();
	assert.equal(first.tabs.length, 1);
	await evaluate('document.cookie="test=one; max-age=600"');
	await run({ action: "new", url: `${url}two` });
	assert.equal((await state()).tabs.length, 2);
	await run({ action: "switch", tab: first.active });
	assert.equal(await evaluate("location.href"), url);
	const other = { conversation: "other" };
	await run({ action: "navigate", url }, other);
	await assert.rejects(run({ action: "switch", tab: first.active }, other), /not found/);
	assert.equal((await run({ action: "evaluate", script: "document.cookie" }, other)).result, "test=one");
	await run({ action: "close", tab: first.active });
	assert.equal(await evaluate("location.pathname"), "/two");
	await engine.close();
	await run({ action: "navigate", url });
	assert.equal(await evaluate("document.cookie"), "test=one");
	const different = { project: "other" };
	await run({ action: "navigate", url }, different);
	assert.equal((await run({ action: "evaluate", script: "document.cookie" }, different)).result, "");
	await assert.rejects(run({ action: "navigate", url: "file:///etc/hosts" }), /HTTP/);
});

test("takeover blocks all project agents, interrupts pending actions and discards private diagnostics on resume", async (t) => {
	const { url, run, human, state, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const pending = assert.rejects(run({ action: "click", selector: "#missing" }), /human control/);
	await until(state, (s) => s.control === "agent");
	await human({ action: "key", key: "Tab" });
	await pending;
	assert.equal((await state()).control, "human");
	await assert.rejects(run({ action: "resume" }), /owner/);
	await assert.rejects(run({ action: "screenshot" }), /human control/);
	await assert.rejects(run({ action: "read" }, { conversation: "other" }), /human control/);
	await human({ action: "evaluate", script: `console.error('private'); fetch('/private').then(r=>r.text())` });
	for (const panel of ["console", "errors", "network"] as const) {
		assert.match(String((await human({ action: "diagnostics", panel })).result), /private/);
	}
	await human({ action: "resume" });
	assert.equal((await state()).control, "idle");
	for (const panel of ["console", "errors", "network"] as const) {
		assert.doesNotMatch(String((await run({ action: "diagnostics", panel })).result), /private/);
	}
	assert.match(String((await run({ action: "diagnostics", panel: "network" })).result), /GET 200 document/);
	assert.match(String((await run({ action: "diagnostics", panel: "console" })).result), /loaded/);
	assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('private'))"), false);
});

test("a newer page takes the place of one that still loads, and handing back waits for none", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { url, run, human, state, evaluate } = await fixture(t);
	const never = `${url}never`;
	await human({ action: "navigate", url: `${url}one` });
	await human({ action: "navigate", url: `${url}two` });
	for (const [command, there] of [
		[{ action: "reload" }, "two"],
		[{ action: "back" }, "one"],
		[{ action: "navigate", url: `${url}three` }, "three"],
	] as const) {
		const load = human({ action: "navigate", url: never });
		await until(state, (s) => !!s.loading);
		assert.equal((await human(command)).result, `${url}${there}`);
		// The person left it: no failure to tell.
		await load;
		assert.equal((await state()).loading, undefined);
	}

	// Handing back while it loads lets an agent in, which can go elsewhere at once.
	const left = human({ action: "navigate", url: never });
	await until(state, (s) => !!s.loading);
	const start = Date.now();
	await human({ action: "resume" });
	assert(Date.now() - start < 2000);
	assert.equal((await state()).control, "idle");
	await run({ action: "navigate", url: `${url}four` });
	await left;
	assert.equal(await evaluate("location.pathname"), "/four");

	// Given up after its time, it no longer keeps the page from answering.
	(await launch.mock.calls[0].result)?.setDefaultNavigationTimeout(500);
	await assert.rejects(human({ action: "navigate", url: never }), /Timeout 500ms/);
	await human({ action: "resume" });
	assert.equal(await evaluate("location.pathname"), "/four");
});

test("a tab's address is what is in front, whatever was asked for since", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { url, run, human, state } = await fixture(t);
	// A server that is only there when a page is loaded again.
	const late = createServer((_, res) =>
		res.writeHead(200, { "content-type": "text/html" }).end("<title>Late</title>"),
	);
	const listen = (port: number) => new Promise<void>((done) => late.listen(port, "127.0.0.1", done));
	const stop = async () => {
		late.closeAllConnections();
		if (late.listening) await new Promise((done) => late.close(done));
	};
	t.after(stop);
	await listen(0);
	const address = late.address();
	assert(address && typeof address !== "string");
	const { port } = address;
	await stop();
	const none = `http://127.0.0.1:${port}/`;
	const never = { action: "navigate", url: `${url}never` } as const;
	const refused = /ERR_CONNECTION_REFUSED/;
	const open = (to: string) => human({ action: "navigate", url: to });

	await human({ action: "new" });
	(await launch.mock.calls[0].result)?.setDefaultNavigationTimeout(1000);
	/** What is in front at first, and how it comes there. */
	const fronts: [string, () => Promise<unknown>][] = [
		[`${url}page`, () => open(`${url}page`)],
		[`${none}a`, () => assert.rejects(open(`${none}a`), refused)],
		["about:blank", async () => {}],
	];
	/** What comes then, and the address after it if that is not the one before. */
	const nexts: [string, string | undefined, () => Promise<unknown>][] = [
		["opens", `${url}b`, () => open(`${url}b`)],
		["nothing listens", `${none}b`, () => assert.rejects(open(`${none}b`), refused)],
		["never answers", undefined, () => assert.rejects(human(never), /Timeout 1000ms/)],
		["a file", undefined, () => assert.rejects(open(`${url}file`), /Download is starting/)],
		[
			"replaced by a newer address",
			`${url}c`,
			async () => {
				const left = human(never);
				await until(state, (s) => !!s.loading);
				await open(`${url}c`);
				await left;
			},
		],
		[
			"a takeover during an agent's load",
			undefined,
			async () => {
				await human({ action: "resume" });
				const load = assert.rejects(run(never), /human control/);
				await until(state, (s) => !!s.loading);
				await human({ action: "takeover" });
				await load;
			},
		],
	];
	for (const [front, come] of fronts) {
		for (const [name, after, then] of nexts) {
			const what = `${front}, then ${name}`;
			await human({ action: "new" });
			await come();
			await then();
			const wanted = after ?? front;
			const addressOf = ({ tabs, active }: BrowserState) => tabs.find((tab) => tab.id === active)?.url;
			assert.equal(addressOf(await state()), wanted, what);
			await human({ action: "resume" });
			assert.equal(addressOf((await run({ action: "tabs" })).result as BrowserState), wanted, what);
			await listen(port);
			assert.equal((await human({ action: "reload" })).result, wanted, `${what}, then Reload`);
			const again = await state();
			assert.equal(addressOf(again), wanted, `${what}, after Reload`);
			if (wanted.startsWith(none)) assert.equal(again.tabs.at(-1)?.title, "Late", what);
			await stop();
			await human({ action: "close", tab: again.active });
		}
	}

	// A window that a page opened, whose address did not open; and what the panel says once the browser is gone.
	await open(url);
	await human({ action: "evaluate", script: `void open("${none}popup")` });
	await until(state, (s) => s.tabs.at(-1)?.url === `${none}popup`);
	await assert.rejects(open(`${none}last`), refused);
	const context = await launch.mock.calls[0].result;
	assert(context);
	await crash(context);
	const { ended } = await until(state, (s) => !!s.ended);
	assert.deepEqual(ended, { why: "crash", url: `${none}last` });
});

test("uploads and downloads are regular project files only, with no overwrite or symlink escape", async (t) => {
	const { url, root, folder, run, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	await writeFile(join(folder, "in.txt"), "from project");
	await writeFile(join(root, "out.txt"), "outside");
	await symlink(root, join(folder, "link"), "junction");
	const upload = (path: string) => run({ action: "upload", selector: "#file", path });
	const download = (path: string) => run({ action: "download", selector: "a", path });
	await assert.rejects(upload("link/out.txt"), /inside the project/);
	await assert.rejects(download("../bad.txt"), /inside the project/);
	await assert.rejects(download("link/bad.txt"), /inside the project/);
	await upload("in.txt");
	assert.equal(await evaluate("document.querySelector('#file').files[0].text()"), "from project");
	await download("out.txt");
	assert.equal(await readFile(join(folder, "out.txt"), "utf8"), "from Chromium");
	await assert.rejects(download("in.txt"), /EEXIST/);
	assert.equal(await readFile(join(folder, "in.txt"), "utf8"), "from project");
});

test("pane polling does not keep an idle profile alive or release takeover", async (t) => {
	const { url, state, human, run } = await fixture(t, 2000);
	await human({ action: "navigate", url });
	await human({ action: "takeover" });
	assert.equal((await state()).tabs.length, 1);
	const closed = await until(state, (s) => s.tabs.length === 0);
	assert.equal(closed.control, "human");
	await assert.rejects(run({ action: "new" }), /human control/);
	await human({ action: "resume" });
	await run({ action: "new" });
	assert.equal((await state()).tabs.length, 1);
});

/** Has Chromium crash as a whole, or only the renderer of the page at `url`. */
async function crash(context: BrowserContext, url?: string) {
	const page = context.pages().find((page) => page.url() === url) ?? context.pages()[0];
	const session = await context.newCDPSession(page);
	const over = url ? page.waitForEvent("crash") : context.waitForEvent("close");
	await Promise.all([over, session.send(url ? "Page.crash" : "Browser.crash").catch(() => {})]);
}

test("says that the browser stopped, and gives the last address", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { url, run, human, state } = await fixture(t);
	const other = { conversation: "other" };
	const otherState = async () => (await run({ action: "state" }, { ...other, agent: false })).state!;
	await run({ action: "new", url: `${url}first` });
	await run({ action: "new", url: `${url}second` });
	await run({ action: "switch", tab: (await state()).tabs[0].id });
	await run({ action: "navigate", url: `${url}other` }, other);
	assert.equal((await state()).ended, undefined);

	// One page alone: its tab goes, the other tabs and conversations stay.
	const context = await launch.mock.calls[0].result;
	assert(context);
	await crash(context, `${url}first`);
	const stopped = await until(state, (s) => !!s.ended);
	assert.deepEqual(stopped.ended, { why: "crash", url: `${url}first` });
	assert.deepEqual(
		stopped.tabs.map((tab) => tab.url),
		[`${url}second`],
	);
	assert.equal((await otherState()).ended, undefined);
	const { result } = await run({ action: "tabs" });
	assert(!("ended" in (result as BrowserState)));
	assert.doesNotMatch(JSON.stringify(result), /first/);
	await run({ action: "switch", tab: stopped.active });
	assert.equal((await state()).ended, undefined);

	// All of Chromium, while the owner is in control: each conversation has its own address, not the last tab's.
	await run({ action: "new", url: `${url}third` });
	await run({ action: "switch", tab: stopped.active });
	await human({ action: "takeover" });
	await crash(context);
	const crashed = await until(state, (s) => !!s.ended);
	assert.deepEqual([crashed.tabs, crashed.control], [[], "human"]);
	assert.deepEqual(crashed.ended, { why: "crash", url: `${url}second` });
	assert.deepEqual((await otherState()).ended, { why: "crash", url: `${url}other` });
	await assert.rejects(run({ action: "tabs" }), /human control/);
	await human({ action: "resume" });
	const after = (await run({ action: "tabs" })).result;
	assert(!("ended" in (after as BrowserState)));
	assert.doesNotMatch(JSON.stringify(after), /second/);

	await run({ action: "navigate", url });
	assert.equal((await state()).ended, undefined);
	assert.deepEqual((await otherState()).ended, { why: "crash", url: `${url}other` });
	assert.equal(launch.mock.callCount(), 2);
});

test("says that an idle browser was closed", async (t) => {
	const { url, engine, run, state } = await fixture(t, 2000);
	await run({ action: "new", url });
	const closed = await until(state, (s) => !!s.ended);
	assert.deepEqual(closed.tabs, []);
	assert.deepEqual(closed.ended, { why: "idle", url });
	await run({ action: "new" });
	assert.equal((await state()).ended, undefined);
	// Closed because Pi stops or the plugin goes off: that was asked for.
	await engine.close();
	assert.equal((await state()).ended, undefined);
});

test("keeps a conversation's last address when it was closed, reopened and closed again", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { url, run, state } = await fixture(t, 2000);
	const mine = `${url}mine`;
	await run({ action: "new", url: mine });
	await until(state, (s) => !!s.ended);
	/**
	 * Another conversation starts Chromium again, and the panel's question gives this one an empty tab. The other one keeps
	 * using it until `rest`: on a slow machine the idle time would be over before the test goes on.
	 */
	async function reopen() {
		const other = { conversation: "other" };
		await run({ action: "new", url: `${url}other` }, other);
		const using = setInterval(() => void run({ action: "tabs" }, other).catch(() => {}), 500);
		const rest = () => clearInterval(using);
		t.after(rest);
		assert.deepEqual(
			(await state()).tabs.map((tab) => tab.url),
			["about:blank"],
		);
		return rest;
	}
	(await reopen())();
	const idle = await until(state, (s) => s.tabs.length === 0);

	const rest = await reopen();
	const context = await launch.mock.calls.at(-1)?.result;
	assert(context);
	await crash(context);
	rest();
	const crashed = await until(state, (s) => s.tabs.length === 0);
	assert.deepEqual(
		[idle.ended, crashed.ended],
		[
			{ why: "idle", url: mine },
			{ why: "crash", url: mine },
		],
	);
});

for (const what of ["Chromium", "the page"]) {
	test(`names the tab in front when ${what} crashes right after another was closed`, async (t) => {
		const launch = t.mock.method(chromium, "launchPersistentContext");
		const { url, run, state, evaluate } = await fixture(t);
		const one = `${url}one`;
		/** Gets a crash ready, as that takes a while, and gives what sets it off and waits for the panel to say so. */
		const arm = async (address: string) => {
			const context = await launch.mock.calls.at(-1)?.result;
			const page = context?.pages().find((page) => page.url() === address);
			assert(context && page);
			const session = await context.newCDPSession(page);
			return async () => {
				void session.send(what === "Chromium" ? "Browser.crash" : "Page.crash").catch(() => {});
				return (await until(state, (s) => !!s.ended)).ended;
			};
		};
		await run({ action: "new", url: one });
		await run({ action: "new", url: `${url}two` });
		const { active } = await state();
		const afterClose = await arm(one);
		await run({ action: "close", tab: active });
		assert.deepEqual(await afterClose(), { why: "crash", url: one });

		// A tab that closes itself.
		await run({ action: "new", url: one });
		await evaluate("void open('/two')");
		await until(state, (s) => s.tabs.at(-1)?.url === `${url}two`);
		const afterOwnClose = await arm(one);
		await evaluate("void setTimeout(close, 50)");
		await until(state, (s) => s.tabs.at(-1)?.url === one);
		assert.deepEqual(await afterOwnClose(), { why: "crash", url: one });

		// Both at once, as the two share a process: the one that was in front counts.
		await run({ action: "new", url: one });
		await evaluate("void open('/two')");
		await until(state, (s) => s.tabs.at(-1)?.url === `${url}two`);
		assert.deepEqual(await (await arm(`${url}two`))(), { why: "crash", url: `${url}two` });
		assert(!(await state()).tabs.some((tab) => tab.url === one));
	});
}

test("does not take a slow start of Chromium for idling", async (t) => {
	const open = chromium.launchPersistentContext.bind(chromium);
	t.mock.method(chromium, "launchPersistentContext", async (...options: Parameters<typeof open>) => {
		await delay(2500);
		return open(...options);
	});
	const { url, run, state } = await fixture(t, 2000);
	await run({ action: "new", url });
	const opened = await state();
	assert.deepEqual([opened.tabs.length, opened.ended], [1, undefined]);
});

/** A JPEG's width in pixels, from its frame header. */
function width(frame: string) {
	const bytes = Buffer.from(frame, "base64");
	for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
		if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xc2) return bytes.readUInt16BE(at + 7);
	}
	assert.fail("No JPEG");
}

test("sends a sharp still once the page is quiet, and only one", async (t) => {
	const { url, run, human, state, evaluate } = await fixture(t);
	const sharp = (s: BrowserState) => !!s.frame && width(s.frame) === 2 * s.viewport.width;
	/** What the panel would see in the next `ms`. */
	async function watched(ms: number) {
		const seen: BrowserState[] = [];
		for (const end = Date.now() + ms; Date.now() < end; await delay(30)) seen.push(await state());
		return seen;
	}
	await run({ action: "resize", width: 390, height: 700 });
	await run({ action: "navigate", url });
	await evaluate("window.resized = 0; addEventListener('resize', () => resized++)");
	const still = await until(state, sharp);
	assert((await watched(1000)).every((s) => s.revision === still.revision));

	await run({ action: "scroll", dx: 0, dy: 200 });
	const moved = await until(state, (s) => s.revision > still.revision && s.scroll?.y === 200 && sharp(s));
	assert.notEqual(moved.frame, still.frame);

	// Pictures for a comment and for an agent keep one pixel per CSS pixel, also right where a still is due.
	for (let shot = 0; shot < 8; shot++) {
		await evaluate(`scrollTo(0, ${shot})`);
		await state();
		await delay(270 + shot * 10);
		assert.equal(width((await run({ action: "screenshot" })).screenshot!), 390);
	}
	const { annotation } = await human({ action: "annotate", x: 20, y: 20 });
	assert.equal(width(annotation!.screenshot), 390);
	await human({ action: "resume" });
	assert.equal(await evaluate("resized"), 0);

	// A caret blinks twice a second. Once both pictures are known, none is soft again.
	await run({ action: "click", selector: "#text" });
	let settled = false;
	for (let turn = 0; turn < 6 && !settled; turn++) {
		const blinking = await watched(1500);
		settled = new Set(blinking.map((s) => s.frame)).size > 1 && blinking.every(sharp);
	}
	assert(settled);

	await run({ action: "navigate", url: `${url}animated` });
	await until(state, (s) => s.tabs[0].url.endsWith("animated") && !sharp(s));
	const animated = await watched(1500);
	assert(new Set(animated.map((s) => s.revision)).size > 5);
	assert(!animated.some(sharp));

	await run({ action: "resize", width: 2100, height: 700 });
	await run({ action: "navigate", url });
	await until(state, (s) => !!s.frame && width(s.frame) === 2100);
	assert(!(await watched(800)).some(sharp));
});

test("a takeover drops an agent's resize that waits for a sharp still", async (t) => {
	const launch = t.mock.method(chromium, "launchPersistentContext");
	const { url, run, human, state } = await fixture(t);
	await run({ action: "navigate", url });
	const context = await launch.mock.calls[0].result;
	assert(context);

	// The still is under way until `release`.
	const taking = Promise.withResolvers<void>();
	const { promise: released, resolve: release } = Promise.withResolvers<void>();
	const open = context.newCDPSession.bind(context);
	t.mock.method(context, "newCDPSession", async (page: Parameters<typeof open>[0]) => {
		const session = await open(page);
		const send = session.send.bind(session);
		t.mock.method(session, "send", async (...message: Parameters<typeof send>) => {
			if (message[0] === "Page.captureScreenshot") {
				taking.resolve();
				await released;
			}
			return send(...message);
		});
		return session;
	});
	const before = await state();
	await taking.promise;

	const refused = assert.rejects(run({ action: "resize", width: 444, height: 500 }), /human control/);
	await until(state, (s) => s.control === "agent");
	await human({ action: "takeover" });
	release();
	await refused;
	const after = await state();
	assert.deepEqual([after.viewport, after.fitPane], [before.viewport, true]);
});
