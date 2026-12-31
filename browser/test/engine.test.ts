// The engine in a real Chromium, against a page served here.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BrowserEngine } from "../engine.ts";
import type { BrowserContext, BrowserType } from "../playwright.ts";
import type { BrowserState, Command, Region, Scope } from "../protocol.ts";
import { testChromium } from "./kit.ts";

const real = await testChromium();

/** The cases, which run at the file's end. */
const cases: [name: string, run: (t: TestContext) => Promise<void>][] = [];
const test = (...each: (typeof cases)[number]) => void cases.push(each);

async function fixture(t: TestContext, idle?: number) {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-browser-"));
	const folder = join(root, "project");
	await mkdir(folder);
	// This case's own way to start Chromium, as another case runs beside it.
	const chromium: BrowserType = {
		executablePath: () => real.executablePath(),
		launchPersistentContext: (...options) => real.launchPersistentContext(...options),
	};
	const launch = t.mock.method(chromium, "launchPersistentContext");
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
	return { url, run, human, evaluate, state, engine, folder, root, launch };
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
	const { launch, run } = await fixture(t);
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

test("says where commented elements are now, to the owner alone and without taking over", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const pins = ["#button", "#gone"];
	const places = async () => (await human({ action: "state", pins })).state!;
	const before = await places();
	assert.equal(before.control, "idle");
	assert.equal(before.places!["#gone"], null);
	await evaluate("scrollTo(0, 30)");
	assert.equal((await places()).places!["#button"]!.y, before.places!["#button"]!.y - 30);
	await evaluate("document.querySelector('#button').style.display = 'none'");
	assert.equal((await places()).places!["#button"], null);
	assert.equal(((await run({ action: "tabs" })).result as BrowserState).places, undefined);
	await assert.rejects(run({ action: "state", pins }), /reserved/);
	// The first of several with one id is not the one that was pressed.
	await evaluate(
		`document.body.insertAdjacentHTML("beforeend", '<i id="text" style="position:fixed;top:300px;left:0">x</i>')`,
	);
	const { anchor } = await human({ action: "annotate", x: 2, y: 308 });
	assert.notEqual(anchor!.selector, "#text");
	assert.equal(anchor!.at.y, 300);
});

test("says where commented elements are whatever their names are, and what of them a list shows", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	await evaluate(`document.body.innerHTML = \`
		<div id="list" style="position:absolute;top:100px;left:50px;width:160px;height:120px;overflow:auto">
			<p style="margin:0;height:40px"></p><p id="row" style="margin:0;height:30px">Row</p><p style="height:400px"></p>
			<b id="out" style="position:fixed;top:400px;left:0">Out</b></div>
		<div id="cut" style="position:absolute;top:300px;left:50px;width:60px;height:20px;overflow:hidden;transform:scale(2);transform-origin:0 0">
			<i id="long" style="display:block;width:200px;height:90px">Long</i></div>
		<div style="position:absolute;top:500px;left:50px"><o:p style="display:block;width:90px;height:30px">Word</o:p></div>\``);
	const word = (await human({ action: "annotate", x: 60, y: 510 })).anchor!;
	assert.match(word.selector, /o\\:p/);
	const pins = [word.selector, "o:p", "#row", "#out", "#long"];
	const places = async () => (await human({ action: "state", pins })).state!.places!;
	const before = await places();
	assert.equal(before[word.selector]!.y, 500);
	// One that can't be asked after has no answer, and stops no other.
	assert.equal(before["o:p"], undefined);
	assert.equal(before["#row"]!.y, 140);
	const { view } = before["#row"]!;
	assert.deepEqual([view.x, view.y, view.height], [50, 100, 120]);
	assert.ok(before["#out"]!.view.height > 400);
	assert.deepEqual(before["#long"]!.view, { x: 50, y: 300, width: 120, height: 40 });
	await human({ action: "evaluate", script: "document.querySelector('#list').scrollTop = 200" });
	const { y, view: still } = (await places())["#row"]!;
	assert.equal(y, -60);
	assert.deepEqual(still, view);
	await human({ action: "evaluate", script: "document.querySelector('#list').scrollTop = 0" });
	// An area in the list goes with its row, one around the list stays with the page.
	const area = async (region: Region) => (await human({ action: "annotate", ...region })).anchor!.selector;
	assert.equal(await area({ x: 60, y: 135, width: 80, height: 40 }), "#row");
	assert.equal(await area({ x: 40, y: 90, width: 180, height: 130 }), "#list");
});

test("says where what is in an SVG is, whole, and lets no box without a size hide it", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	await evaluate(`document.body.innerHTML = \`<style>svg{display:block;position:absolute;left:20px;width:300px;height:300px}</style>
		<svg viewBox="0 0 100 100" style="top:0"><svg x="20" y="20" width="60" height="60"><rect id="inner" width="50" height="50"/></svg></svg>
		<svg viewBox="0 0 100 100" style="top:300px"><foreignObject x="10" y="10" width="80" height="20">
			<div id="fo" style="height:20px">Label</div></foreignObject>
			<line id="flat" x1="10" x2="90" y1="60" y2="60" stroke="black" stroke-width="4"/></svg>
		<div style="position:absolute;top:0;left:400px;width:0;height:0;overflow:hidden"><div id="none"
			style="width:50px;height:50px"></div></div>
		<div style="position:absolute;top:100px;left:400px;width:100px;height:60px;overflow:hidden">
			<svg viewBox="0 0 100 100" style="left:0"><rect id="cut" width="100" height="100"/></svg></div>\``);
	const places = (await human({ action: "state", pins: ["#inner", "#fo", "#flat", "#none", "#cut"] })).state!.places!;
	const window = { x: 0, y: 0, ...(await human({ action: "state" })).state!.viewport };
	assert.deepEqual(places["#inner"], { x: 80, y: 60, view: window });
	assert.deepEqual(places["#fo"], { x: 50, y: 330, view: window });
	assert.deepEqual(places["#flat"]!.view, window);
	assert.deepEqual(places["#none"]!.view, window);
	assert.deepEqual(places["#cut"]!.view, { x: 400, y: 100, width: 100, height: 60 });
	const pressed = async (x: number, y: number) => (await human({ action: "annotate", x, y })).annotation!.region;
	assert.deepEqual(await pressed(100, 80), { x: 80, y: 60, width: 150, height: 150 });
	assert.deepEqual(await pressed(60, 340), { x: 50, y: 330, width: 240, height: 60 });
});

test("names the element that was pressed, also in a form whose fields have the names of its properties", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const fields = ["children", "id", "parentElement", "localName", "clientWidth", "getBoundingClientRect"];
	await evaluate(`document.body.innerHTML = \`<form style="width:300px;margin:0;padding:20px">
		<p id="g1" style="height:40px;margin:0">Guests</p><p class="when" style="height:40px;margin:0">When</p>
		${fields.map((name) => `<input type="hidden" name="${name}">`).join("")}</form>\``);
	const [x, y] = (await evaluate(`(() => { const r = document.querySelector(".when").getBoundingClientRect();
		return [r.x + 20, r.y + 20]; })()`)) as [number, number];
	const { anchor, annotation } = await human({ action: "annotate", x, y });
	const matched = await human({
		action: "evaluate",
		script: `document.querySelector(${JSON.stringify(anchor!.selector)}).className`,
	});
	assert.equal(matched.result, "when", anchor!.selector);
	assert.equal(JSON.parse(annotation!.element!).selector, anchor!.selector);
	const { places } = (await human({ action: "state", pins: [anchor!.selector] })).state!;
	assert.equal(places![anchor!.selector]!.y, annotation!.region.y);
	// The form itself has these names as well.
	const form = await human({ action: "annotate", x, y: y - 65 });
	assert.match(form.anchor!.selector, /form:nth-child\(\d+\)$/);
	const at = (await human({ action: "state", pins: [form.anchor!.selector] })).state!.places!;
	assert.equal(at[form.anchor!.selector]!.x, form.anchor!.at.x);
});

test("names what was pressed inside a component, and says where it is as the component's own list scrolls", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const buttons = (name: string) => Array.from({ length: 20 }, (_, n) => `<button>${name} ${n}</button>`).join("");
	const css = `<style>main{height:500px;overflow:auto;background:white}button{margin:20px;height:40px;display:block}</style>`;
	await evaluate(`(() => {
		document.body.style.margin = 0;
		document.body.innerHTML = \`<my-app style="display:block"><main><button>Not shown</button></main></my-app>
			<my-list style="position:absolute;top:0;left:300px;width:200px"><p id="row" style="height:40px;margin:0">Given</p>
				<p style="height:600px;margin:0">Rest</p></my-list>
			<my-shut style="position:absolute;top:600px;left:0;width:100px;height:40px"></my-shut>\`;
		const shadow = (host, html, mode = "open") => {
			const root = host.attachShadow({ mode });
			root.innerHTML = html;
			return root;
		};
		const app = shadow(document.querySelector("my-app"), \`${css}<h1>Chairs</h1><main>${buttons("Buy")}</main>\`);
		// A component in the component, whose button gets its words from outside, and has an id that is there outside as well.
		app.querySelector("main").insertAdjacentHTML("afterbegin", "<my-button id='a >> b' style='display:block'>Pay now</my-button>");
		shadow(app.querySelector("my-button"), "<style>button{width:200px;height:60px}</style><button id='row'><slot></slot></button>");
		shadow(document.querySelector("my-list"), "<div id='box' style='height:120px;overflow:auto'><slot></slot></div>");
		shadow(document.querySelector("my-shut"), "<b>Shut</b>", "closed");
		window.pressed = [];
		for (const button of app.querySelectorAll("button")) button.onclick = () => pressed.push(button.textContent);
	})()`);
	const inside = `document.querySelector("my-app").shadowRoot`;
	const ask = async (script: string) => (await human({ action: "evaluate", script })).result;
	const boxOf = async (element: string) =>
		(await ask(
			`(({ x, y, width, height }) => ({ x, y, width, height }))(${element}.getBoundingClientRect())`,
		)) as Region;
	const place = async (selector: string) =>
		(await human({ action: "state", pins: [selector] })).state!.places![selector]!;
	const press = async (x: number, y: number) => {
		const { anchor, annotation } = await human({ action: "annotate", x, y });
		return { anchor: anchor!, region: annotation!.region, element: JSON.parse(annotation!.element!) };
	};

	const box = await boxOf(`${inside}.querySelectorAll("button")[2]`);
	const buy = await press(box.x + 10, box.y + 10);
	assert.deepEqual([buy.element.tag, buy.element.text], ["button", "Buy 2"]);
	assert.deepEqual(buy.region, box);
	const list = await boxOf(`${inside}.querySelector("main")`);
	const before = await place(buy.anchor.selector);
	assert.equal(before.y, box.y);
	assert.deepEqual([before.view.y, before.view.height], [list.y, 500]);
	await ask(`${inside}.querySelector("main").scrollTop = 100`);
	assert.deepEqual(await place(buy.anchor.selector), { ...before, y: box.y - 100 });
	// The agent's tools take the same selector, and find that one alone.
	await human({ action: "click", selector: buy.element.selector });
	assert.deepEqual(await ask("pressed"), ["Buy 2"]);
	await ask(`${inside}.querySelector("main").scrollTop = 0`);

	const pay = await boxOf(`${inside}.querySelector("my-button").shadowRoot.querySelector("button")`);
	const inner = await press(pay.x + 5, pay.y + 5);
	assert.deepEqual([inner.element.tag, inner.element.text], ["button", "Pay now"]);
	assert.equal((await place(inner.anchor.selector)).y, pay.y);
	await human({ action: "click", selector: inner.element.selector });

	// What was given to a component is cut off by the component's list.
	const given = await press(310, 10);
	assert.deepEqual([given.element.selector, given.element.text], ["#row", "Given"]);
	assert.deepEqual((await place("#row")).view.height, 120);
	// An area around that list is on the page, one in it on the row.
	const area = async (region: Region) => (await human({ action: "annotate", ...region })).anchor!;
	assert.equal((await area({ x: 305, y: 5, width: 100, height: 30 })).selector, "#row");
	const around = await area({ x: 290, y: 0, width: 220, height: 130 });
	assert.match(around.selector, /my-list:nth-child\(\d+\) >> #box$/);
	assert.equal((await place(around.selector)).y, around.at.y);
	// A closed one keeps to itself.
	assert.equal((await press(10, 610)).element.tag, "my-shut");
});

test("names what was pressed in a frame, and says where it is as the frame scrolls", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const buttons = `<style>body{margin:0}button{display:block;width:90px;height:40px}</style>
		<button>Cancel</button><button onclick="this.textContent='Bought'">Buy</button><div style="height:2000px"></div>`;
	// One as a gallery has it, one drawn at half its size with an edge, a frame and a component in it, and a foreign one.
	await evaluate(`(async () => {
		document.body.innerHTML = \`<style>iframe{position:absolute;border:0}</style><form name="host"></form>
			<iframe id="plain" style="top:62px;left:24px;width:300px;height:400px"></iframe>
			<iframe id="small" style="top:60px;left:400px;width:400px;height:400px;border:10px solid;padding:20px;transform:scale(.5);transform-origin:0 0"></iframe>
			<iframe id="shut" sandbox style="top:500px;left:24px;width:100px;height:50px"></iframe>\`;
		const show = (frame, html) => new Promise((done) => { frame.onload = done; frame.srcdoc = html; });
		await show(document.querySelector("#plain"), ${JSON.stringify(buttons)});
		await show(document.querySelector("#small"), "<style>body{margin:0}</style><iframe style='margin:20px;border:0;width:200px;height:100px'></iframe><my-app style='display:block'></my-app><svg id='art' style='display:block;width:80px;height:80px'><rect width='80' height='80'/></svg>");
		const inner = document.querySelector("#small").contentDocument;
		await show(inner.querySelector("iframe"), ${JSON.stringify(buttons)});
		inner.querySelector("my-app").attachShadow({ mode: "open" }).innerHTML = "<p style='margin:0;height:60px'>Given <b>here</b></p>";
		return 1;
	})()`);
	const ask = (script: string) => human({ action: "evaluate", script });
	const press = async (region: { x: number; y: number; width?: number; height?: number }) => {
		const { anchor, annotation } = await human({ action: "annotate", ...region });
		return { anchor: anchor!, region: annotation!.region, element: JSON.parse(annotation!.element!) };
	};
	const place = async (selector: string) =>
		(await human({ action: "state", pins: [selector] })).state!.places![selector]!;

	const buy = await press({ x: 40, y: 120 });
	assert.deepEqual([buy.element.tag, buy.element.text], ["button", "Buy"]);
	assert.deepEqual(buy.region, { x: 24, y: 102, width: 90, height: 40 });
	const before = await place(buy.anchor.selector);
	assert.deepEqual([before.x, before.y, before.view], [24, 102, { x: 24, y: 62, width: 300, height: 400 }]);
	// An area in the frame goes with what is in it, one around the frame stays with the page.
	assert.equal((await press({ x: 26, y: 104, width: 80, height: 34 })).anchor.selector, buy.anchor.selector);
	assert.equal((await press({ x: 10, y: 50, width: 330, height: 420 })).anchor.selector, "#plain");
	await ask(`document.querySelector("#plain").contentWindow.scrollTo(0, 60)`);
	assert.equal((await place(buy.anchor.selector)).y, 42);
	// The agent's tools take the same selector.
	await human({ action: "click", selector: buy.element.selector });
	assert.equal(
		(await ask(`document.querySelector("#plain").contentDocument.querySelectorAll("button")[1].textContent`)).result,
		"Bought",
	);

	// The small one's content begins at 400 + (10 + 20) / 2, and the one in it 20 / 2 further.
	const deep = await press({ x: 430, y: 110 });
	assert.deepEqual([deep.element.tag, deep.element.text], ["button", "Buy"]);
	assert.deepEqual(deep.region, { x: 425, y: 105, width: 45, height: 20 });
	assert.deepEqual((await place(deep.anchor.selector)).view, { x: 425, y: 85, width: 100, height: 50 });
	const boxOf = async (what: string) =>
		(
			await ask(`(() => { const r = document.querySelector("#small").contentDocument.${what}.getBoundingClientRect();
				return { x: 415 + r.x / 2, y: 75 + r.y / 2, width: r.width / 2, height: r.height / 2 }; })()`)
		).result as Region;
	const app = await boxOf(`querySelector("my-app")`);
	const given = await press({ x: app.x + 100, y: app.y + 20 });
	assert.deepEqual([given.element.tag, given.element.text], ["p", "Given here"]);
	assert.deepEqual(given.region, app);
	assert.equal((await place(given.anchor.selector)).y, app.y);
	const art = await boxOf(`querySelector("#art")`);
	const drawn = await press({ x: art.x + 10, y: art.y + 10 });
	assert.equal(drawn.element.tag, "rect");
	assert.deepEqual((await place(drawn.anchor.selector)).view, { x: 415, y: 75, width: 200, height: 200 });
	// One of another origin keeps to itself.
	assert.deepEqual((await press({ x: 40, y: 520 })).element.tag, "iframe");
});

test("does not cut off what is in the top layer by what it stands in", async (t) => {
	const { url, run, human, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	await evaluate(`document.body.innerHTML = \`<div style="overflow:hidden;transform:translateX(0);width:200px;height:60px">Slide
		<div popover id="tip" style="width:200px;height:120px;padding:0;border:0"><p id="x" style="height:30px;margin:0">Free delivery</p>
			<i id="far" style="position:absolute;top:300px">Far</i></div>
		<dialog id="ask" style="padding:0;border:0;overflow:visible"><p id="sure" style="height:30px;width:90px;margin:0">Sure?</p></dialog>
		<dialog id="note" style="padding:0;border:0"><p id="flat" style="height:30px;width:90px;margin:0">Note</p></dialog>
		<div id="full"><p id="all" style="height:30px;margin:0">All</p></div></div>\`;
		document.querySelector("#tip").showPopover()`);
	const view = async (id: string) => (await human({ action: "state", pins: [id] })).state!.places![id]!.view;
	const whole = { x: 0, y: 0, ...(await human({ action: "state" })).state!.viewport };
	const box = async (id: string) =>
		(
			await human({
				action: "evaluate",
				script: `(({ x, y, width, height }) => ({ x, y, width, height }))(document.querySelector("${id}").getBoundingClientRect())`,
			})
		).result;
	assert.deepEqual(await view("#tip"), whole);
	// The popover scrolls by itself, and cuts off what is in it.
	assert.deepEqual(await view("#x"), await box("#tip"));
	await human({ action: "evaluate", script: `document.querySelector("#ask").showModal()` });
	assert.deepEqual(await view("#sure"), whole);
	// One that is not modal stands in its parent like anything else.
	await human({
		action: "evaluate",
		script: `document.querySelector("#ask").close(); document.querySelector("#note").show()`,
	});
	assert.ok((await view("#flat")).height <= 60);
	// What fills the screen lies above it too.
	await human({ action: "evaluate", script: `document.querySelector("#full").requestFullscreen().then(() => {})` });
	assert.deepEqual(await view("#all"), whole);
});

test("knows every box that places and cuts off what is absolute or fixed in it", async (t) => {
	const { url, human } = await fixture(t);
	await human({ action: "navigate", url });
	const makes = [
		"transform",
		"translate",
		"rotate",
		"scale",
		"perspective",
		"filter",
		"backdrop-filter",
		"offset-path",
	];
	const styles = [
		"translate:0 0",
		"rotate:0deg",
		"scale:1",
		"transform:translateX(0)",
		"perspective:100px",
		"filter:blur(0)",
		"backdrop-filter:blur(0)",
		"transform-style:preserve-3d",
		"offset-path:path('M0 0')",
		"contain:layout",
		"contain:paint",
		"contain:strict",
		"contain:content",
		"contain:size",
		"content-visibility:auto",
		"container-type:size",
		"position:relative",
		"opacity:.9",
		"clip-path:inset(0)",
		...[...makes, "contain", "transform-style", "position", "opacity"].map((name) => `will-change:${name}`),
	];
	// The box itself scrolls, or stands in one that does.
	const boxes = styles.flatMap((style) => [
		[`${style};overflow:auto`, ""],
		["overflow:auto", style],
		["overflow:auto", `display:contents;${style}`],
	]);
	for (const [outer, inner] of boxes) {
		// What moves with the scroll is cut off by the box, and nothing else is.
		const script = `(() => {
			document.body.innerHTML = \`<div id="box" style="margin:120px 0 0 80px;width:200px;height:120px;${outer}"><div style="height:600px;${inner}">
				<b id="absolute" style="position:absolute;top:20px;left:0">A</b>
				<b id="fixed" style="position:fixed;top:20px;left:0">F</b></div></div>\`;
			const at = () => ["absolute", "fixed"].map((id) => document.getElementById(id).getBoundingClientRect().y);
			const from = at();
			document.querySelector("#box").scrollTop = 50;
			return at().map((y, index) => y !== from[index]);
		})()`;
		const moves = (await human({ action: "evaluate", script })).result;
		const { places } = (await human({ action: "state", pins: ["#absolute", "#fixed"] })).state!;
		const cut = ["#absolute", "#fixed"].map((id) => places![id]!.view.height === 120);
		assert.deepEqual(cut, moves, `${outer} / ${inner}`);
	}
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
	const { launch, url, run, human, state, evaluate } = await fixture(t);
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
	const { launch, url, run, human, state } = await fixture(t);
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
	const { launch, url, run, human, state } = await fixture(t);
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
	const { launch, url, run, state } = await fixture(t, 2000);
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
		const { launch, url, run, state, evaluate } = await fixture(t);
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
	const { launch, url, run, state } = await fixture(t, 2000);
	launch.mock.mockImplementation(async (...options) => {
		await delay(2500);
		return real.launchPersistentContext(...options);
	});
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

const sharp = (s: BrowserState) => !!s.frame && width(s.frame) === 2 * s.viewport.width;

/** What the panel would see in the next `ms`. */
async function watched(state: () => Promise<BrowserState>, ms: number) {
	const seen: BrowserState[] = [];
	for (const end = Date.now() + ms; Date.now() < end; await delay(30)) seen.push(await state());
	return seen;
}

/**
 * Has the stills fail that `fails` names, the first one being 1, and gives how many were tried of each picture of the
 * screencast. Of each, as a slow machine may show the same page in more pictures than a fast one.
 */
async function triedStills(t: TestContext, context: BrowserContext | undefined, fails: (still: number) => boolean) {
	assert(context);
	const tried: number[] = [];
	let last: string | undefined;
	let aim = 0;
	let stills = 0;
	const open = context.newCDPSession.bind(context);
	t.mock.method(context, "newCDPSession", async (page: Parameters<typeof open>[0]) => {
		const session = await open(page);
		session.on("Page.screencastFrame", ({ data }) => {
			if (data !== last) tried.push(0);
			last = data;
		});
		const send = session.send.bind(session);
		t.mock.method(session, "send", async (...message: Parameters<typeof send>) => {
			// A still begins with this question. A newer picture may come before it is taken.
			if (message[0] === "Page.getLayoutMetrics") aim = tried.length - 1;
			if (message[0] === "Page.captureScreenshot") {
				tried[aim]++;
				if (fails(++stills)) throw new Error("Unable to capture screenshot");
			}
			return send(...message);
		});
		return session;
	});
	return tried;
}

test("sends a sharp still once the page is quiet, and only one", async (t) => {
	const { url, run, human, state, evaluate } = await fixture(t);
	await run({ action: "resize", width: 390, height: 700 });
	await run({ action: "navigate", url });
	await evaluate("window.resized = 0; addEventListener('resize', () => resized++)");
	const still = await until(state, sharp);
	assert((await watched(state, 1000)).every((s) => s.revision === still.revision));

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
		const blinking = await watched(state, 1500);
		settled = new Set(blinking.map((s) => s.frame)).size > 1 && blinking.every(sharp);
	}
	assert(settled);

	await run({ action: "navigate", url: `${url}animated` });
	await until(state, (s) => s.tabs[0].url.endsWith("animated") && !sharp(s));
	const animated = await watched(state, 1500);
	assert(new Set(animated.map((s) => s.revision)).size > 5);
	assert(!animated.some(sharp));

	await run({ action: "resize", width: 2100, height: 700 });
	await run({ action: "navigate", url });
	await until(state, (s) => !!s.frame && width(s.frame) === 2100);
	assert(!(await watched(state, 800)).some(sharp));
});

test("takes the sharp still again when the first one fails", async (t) => {
	const { launch, url, run, state } = await fixture(t);
	await run({ action: "navigate", url });
	const tried = await triedStills(t, await launch.mock.calls[0].result, (still) => still === 1);
	// The page itself holds still: nothing new comes that would set off another one.
	await until(state, sharp);
	const then = [...tried];
	assert(then.reduce((sum, each) => sum + each) > 1);
	// Once it is there, no more are taken of the same picture.
	await watched(state, 1000);
	assert.deepEqual(tried.slice(0, then.length), then);
});

test("gives up on a picture's sharp still after three tries, until a new picture comes", async (t) => {
	const { launch, url, run, state, evaluate } = await fixture(t);
	await run({ action: "navigate", url });
	const tried = await triedStills(t, await launch.mock.calls[0].result, () => true);
	await until(state, () => tried.at(-1) === 3);
	await watched(state, 1000);
	const before = tried.length;
	await evaluate("document.querySelector('#button').textContent = 'New'");
	await until(state, () => tried.length > before && tried.at(-1) === 3);
	await watched(state, 1000);
	assert.equal(Math.max(...tried), 3);
	// The soft picture stays.
	const { frame, viewport } = await state();
	assert.equal(width(frame ?? ""), viewport.width);
});

test("a takeover drops an agent's resize that waits for a sharp still", async (t) => {
	const { launch, url, run, human, state } = await fixture(t);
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

// Two at once: they mostly wait. Not more, as some of them look at how long something takes.
describe("the engine", { concurrency: 2 }, () => {
	for (const each of cases) it(...each);
});
