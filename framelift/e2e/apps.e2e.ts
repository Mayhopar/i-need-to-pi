// The apps beside the chat on Pi Roam's own test server, in headless Chromium, the whole bundle loaded: the launcher,
// the right panel's toggle, the pins, the account at the sidebar's foot and the sidebar's toggle in the title bar, on
// a desktop (light and dark) and on a phone, a screenshot of each state, and no error in the page's console.
//
// Not part of `node --test framelift/test/`: it needs Pi Roam installed beside the bundle (`node_modules`), Pi's Node
// and a Chromium (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 framelift/e2e/apps.e2e.ts

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const PANEL = "[data-frame-panel-toggle]";
const SIDEBAR = "[data-frame-sidebar-toggle]";
const APPS = "[data-coding-session] [data-frame-apps]";
/** The "+" of the launcher's group: the chat's own group shows none while the chat is alone in it. */
const APPS_ADD = "[data-pane-group]:has([data-frame-apps]) [data-coding-add]";
const CHAT_TAB = '[data-pane-tab="transcript"]';
const CHAT = '[data-pane-body][data-pane="transcript"]';
const GRAPH = "local.graph.pane";
const TASKS = "local.tasks.pane";

/**
 * A plugin for the "app" look alone, written beside the test's project folder (a plugin may not lie inside another):
 * it says what the desktop apps' host bridge says of the window (a title bar of its own, never a row shared with the
 * app), so the bar is drawn in a browser as it is in the Mac app, less the app's own buttons.
 */
async function separateBar(folder: string): Promise<string> {
	const root = join(folder, "separate-bar");
	await mkdir(root);
	await writeFile(
		join(root, "plugin.json"),
		JSON.stringify({
			name: "test.separate-bar",
			version: "0.0.1",
			title: "Separate bar",
			description: "Says the window has a title bar of its own.",
			requires: ["pi.chrome"],
		}),
	);
	await writeFile(
		join(root, "web.tsx"),
		[
			'import { defineFacet } from "@earendil-works/pi-roam/v1";',
			'import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";',
			"export default defineFacet((_host, self) => {",
			"	self.contribute(HostNeedsSeparateBar, true);",
			"});",
		].join("\n"),
	);
	return root;
}

for (const look of ["desktop", "app", "phone"] as const) {
	describe(`the apps beside the chat (${look})`, { skip: BROWSER_SKIP }, () => {
		let page: OpenedPage;
		let folder: FolderPath;
		let pi: WorkspaceId;
		let home: WorkspaceId;
		let fix: SessionId;

		const shot = (name: string) => page.browser.screenshot(join(SHOTS, `apps-${look}-${name}.png`));
		const js = <T>(code: string) => page.browser.evaluate<T>(code);
		const attr = (selector: string, name: string) =>
			js<string | null>(
				`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)}) ?? null`,
			);
		const exists = (selector: string) => js<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`);
		const waitFor = (selector: string) =>
			page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
		const waitGone = (selector: string) =>
			page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
		const waitAttr = (selector: string, name: string, value: string) =>
			page.browser.wait(
				`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)}) === ${JSON.stringify(value)}`,
			);
		/** Where an element lies, `null` while it is not laid out. */
		const box = (selector: string) =>
			js<{ left: number; right: number; top: number; bottom: number; width: number } | null>(
				`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width === 0 ? null : { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; })()`,
			);
		const session = () => `/w/${pi}/${home}/${fix}`;
		const openSession = async () => {
			await page.open(`${session()}?app=pi.coding.app`);
			await page.browser.wait(
				`document.querySelector('[data-coding-session]')?.innerText.includes('The login works again.')`,
			);
			await waitFor(PANEL);
		};

		before(async () => {
			folder = ids.folder(await mkdtemp(join(tmpdir(), "apps-page-")));
			page = await openPage(
				{
					plugins: [
						TEST_MODEL_PROVIDER,
						join(import.meta.dirname, "../.."),
						...(look === "app" ? [await separateBar(folder)] : []),
					],
					as: machineOwner,
					viewport: look === "phone" ? PHONE : DESKTOP,
				},
				context,
			);
			await page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				pi = await things.pi({}, ctx);
				home = (
					await makeWorkspace(things, Project, { workspace: pi, name: "webshop", input: { folder }, by }, ctx)
				).workspace;
				const provider = await testModelProvider(
					page.server,
					{ workspace: home, by: page.as, script: ["The login works again."] },
					context,
				);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				fix = sessionOf(
					(
						await makeWorkspace(
							things,
							SessionWorkspace,
							{ workspace: home, name: "Fix login", input: { model }, by },
							ctx,
						)
					).workspace,
				);
			}, context);
			const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
				(await page.server.client(page.as, context)).root(fn, context);
			await asOwner(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: fix, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx)))
					.rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: fix, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
				const feed = await ctx.get(AgentConversation, { session: fix, conversation: main });
				await withTicks(feed, "send")!.submit(
					{ parts: ["The login button does nothing"], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				);
			});
		});

		after(async () => {
			await page?.close(context);
			await rm(folder, { recursive: true, force: true });
		});

		/** The parts the launcher lists, group by group. */
		const listed = () =>
			js<string[][]>(
				`[...document.querySelectorAll('${APPS} section')].map((group) => [...group.querySelectorAll('[data-frame-app]')].map((row) => row.dataset.frameApp))`,
			);
		const row = (part: string) => `${APPS} [data-frame-app="${part}"] button:not([data-frame-pin])`;
		const pane = (part: string) => `[data-coding-session] [data-pane-tab="side:${part}"]`;
		const dark = async (name: string) => {
			await page.browser.colorScheme("dark");
			// The colours ease from one scheme to the other: the picture waits for them.
			await new Promise((done) => setTimeout(done, 400));
			await shot(`${name}-dark`);
			await page.browser.colorScheme("light");
			await new Promise((done) => setTimeout(done, 400));
		};

		if (look !== "phone") {
			/** The toggle's and the content card's left edges. */
			const edges = async () => {
				// What a move changed is laid out and drawn a frame later.
				await js("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
				return edgesNow();
			};
			const edgesNow = async () => ({
				toggle: (await box(SIDEBAR))!.left,
				card: (await box("[data-coding-app] > main"))!.left,
			});
			/** What draws an icon button's box, as the page computed it. */
			const drawn = (selector: string) =>
				js<Record<string, string>>(
					`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const s = getComputedStyle(e); const b = getComputedStyle(e, '::before'); const i = e.querySelector('svg').getBoundingClientRect(); return { width: s.width, height: s.height, radius: s.borderTopLeftRadius, background: s.backgroundColor, color: s.color, cursor: s.cursor, display: s.display, justify: s.justifyContent, hit: b.width + ' ' + b.height, icon: i.width + ' ' + i.height, centred: String(Math.abs(i.left + i.width / 2 - (e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2)) < 0.6), density: e.dataset.density, hierarchy: e.dataset.hierarchy, semantic: e.dataset.semantic, button: String(e.hasAttribute('data-icon-button')) }; })()`,
				);

			it("the account is an initial at the sidebar's foot, and the sidebar's toggle travels with the content's edge", async () => {
				await openSession();
				// The account: at the foot's start, the round initial alone, in a box of the foot's buttons' size; its name
				// is its accessible name and its tooltip. None in the title bar.
				const account = (await box("[data-frame-account]"))!;
				const foot = (await box("[data-coding-rail-foot]"))!;
				const gear = (await box("[data-coding-pi-settings]"))!;
				assert.ok(
					account.left - foot.left < 24 && account.right <= gear.left,
					JSON.stringify({ account, foot, gear }),
				);
				assert.deepEqual([account.width, account.bottom - account.top], [gear.width, gear.bottom - gear.top]);
				assert.equal(await exists("header[data-title-bar] [data-account]"), false);
				// The test server names its person after the machine's user, so the name is read, not written here.
				const label = (await attr("[data-frame-account]", "aria-label")) ?? "";
				assert.match(label, /^.+, your settings$/);
				const person = label.slice(0, -", your settings".length);
				assert.equal(await page.browser.text("[data-frame-account]"), person.slice(0, 1).toUpperCase());
				assert.equal(await box("[data-coding-rail-collapse]"), null);
				const at = (await box("[data-frame-account]"))!;
				await page.browser.call("Input.dispatchMouseEvent", {
					type: "mouseMoved",
					x: (at.left + at.right) / 2,
					y: (at.top + at.bottom) / 2,
				});
				await page.browser.wait(
					`[...document.querySelectorAll('[role="tooltip"], [data-side]')].some((tip) => tip.textContent === ${JSON.stringify(person)})`,
				);
				await shot("account-tip");
				await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 450 });
				// The toggle: in the window's top row, over the content card's left edge.
				const toggle = (await box(SIDEBAR))!;
				const bar = (await box("header[data-title-bar]"))!;
				assert.ok(toggle.top >= bar.top && toggle.bottom <= bar.bottom + 1, JSON.stringify({ toggle, bar }));
				const expanded = await edges();
				assert.ok(Math.abs(expanded.toggle - expanded.card) <= 1 && expanded.card > 200, JSON.stringify(expanded));
				assert.equal(await attr(SIDEBAR, "aria-expanded"), "true");
				await shot("frame");
				await dark("frame");
				// It travels with that edge while the splitter is dragged: looked at with the button still held.
				let held: Awaited<ReturnType<typeof edges>> | undefined;
				const splitter = (await box("[data-coding-splitter]"))!;
				await page.browser.drag("[data-coding-splitter]", splitter.left + 90, 400, async () => {
					held = await edges();
					await shot("dragging");
				});
				assert.ok(held !== undefined && Math.abs(held.toggle - held.card) <= 1, JSON.stringify(held));
				assert.ok(Math.abs(held.card - expanded.card - 90) <= 3, JSON.stringify({ held, expanded }));
				const wide = await edges();
				assert.ok(Math.abs(wide.toggle - wide.card) <= 1, JSON.stringify(wide));
				if (look === "app") {
					// The Mac app draws its own controls at the bar's start and tells the page their room
					// (`--titlebar-area-x`, set by its bridge). Only the bar's own rule is checked, with the variables set by
					// hand; the Mac app itself is not run. With the edge right of that room, the toggle is at the edge.
					await js(
						`document.documentElement.style.setProperty('--titlebar-area-x', '300px'), document.documentElement.style.setProperty('--titlebar-area-width', 'calc(100% - 300px)')`,
					);
					const beside = await edges();
					assert.ok(Math.abs(beside.toggle - beside.card) <= 1 && beside.card > 300, JSON.stringify(beside));
					await shot("host-controls-expanded");
					// The edge dragged left of that room: the toggle stops right after the controls, and no further.
					let stopped: Awaited<ReturnType<typeof edges>> | undefined;
					const now = (await box("[data-coding-splitter]"))!;
					await page.browser.drag("[data-coding-splitter]", now.left - 220, 400, async () => {
						stopped = await edges();
						await shot("host-controls-dragging");
					});
					assert.ok(
						stopped !== undefined && stopped.card < 300 && stopped.toggle === 300,
						JSON.stringify(stopped),
					);
					// Collapsed, the edge is far left of it: the toggle stays right after the controls.
					await page.browser.click(SIDEBAR);
					await waitFor("[data-coding-sidebar][data-collapsed]");
					await page.browser.wait(
						`document.querySelector(${JSON.stringify(SIDEBAR)}).getBoundingClientRect().left === 300`,
					);
					assert.ok((await edges()).card < 100);
					await shot("host-controls-collapsed");
					await page.browser.click(SIDEBAR);
					await waitGone("[data-coding-sidebar][data-collapsed]");
					await js(
						`document.documentElement.style.removeProperty('--titlebar-area-x'), document.documentElement.style.removeProperty('--titlebar-area-width')`,
					);
				}
				// Collapsed: the sidebar is its icons, the account the same initial, the toggle at the card's edge again,
				// or at the bar's start where that is further right.
				await page.browser.click(SIDEBAR);
				await waitFor("[data-coding-sidebar][data-collapsed]");
				await waitAttr(SIDEBAR, "aria-expanded", "false");
				assert.equal(await attr(SIDEBAR, "aria-label"), "Expand sidebar");
				const small = (await box("[data-frame-account]"))!;
				assert.deepEqual([small.width, small.bottom - small.top], [account.width, account.bottom - account.top]);
				const collapsed = await edges();
				console.log(
					`${look}: collapsed, the card starts at ${collapsed.card} and the toggle at ${collapsed.toggle}`,
				);
				assert.ok(collapsed.toggle >= collapsed.card - 1 && collapsed.toggle < 100, JSON.stringify(collapsed));
				await shot("sidebar-collapsed");
				// The account opens the person's own settings, as the bar's did.
				await page.browser.click("[data-frame-account]");
				await page.browser.wait("location.search.includes('modal=pi.chrome.me')");
				await shot("account-open");
				await page.browser.escape();
				await page.browser.wait("!location.search.includes('modal=')");
				await page.browser.click(SIDEBAR);
				await waitGone("[data-coding-sidebar][data-collapsed]");
				await waitAttr(SIDEBAR, "aria-expanded", "true");
				const back = await edges();
				assert.ok(Math.abs(back.toggle - back.card) <= 1, JSON.stringify(back));
				assert.deepEqual(page.browser.errors, []);
			});

			it("a chat read is marked as unread from its menu, until it is opened again or marked as read", async () => {
				await openSession();
				const item = `[data-coding-item="${fix}"]`;
				const dot = `${item} [data-session-mark="unread"]`;
				const choose = async (words: string) => {
					const at = (await box(item))!;
					const [x, y] = [at.left + 60, (at.top + at.bottom) / 2];
					for (const type of ["mousePressed", "mouseReleased"])
						await page.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "right", clickCount: 1 });
					const found = `[...document.querySelectorAll('[data-coding-context-menu] [role="menuitem"]')].find((each) => each.textContent === '${words}')`;
					await page.browser.wait(`${found} !== undefined`);
					await shot(words.replaceAll(" ", "-").toLowerCase());
					await js(`${found}.click()`);
					await waitGone("[data-coding-context-menu]");
				};
				assert.equal(await exists(dot), false);
				await choose("Mark as unread");
				await waitFor(dot);
				await shot("marked-unread");
				await choose("Mark as read");
				await waitGone(dot);
				await choose("Mark as unread");
				await waitFor(dot);
				// Kept: elsewhere, and after a reload. Opened, it is read.
				await page.open("/?app=pi.coding.app");
				await page.browser.click("[data-coding-fold]");
				await waitFor(dot);
				await page.browser.click(`${item} [data-coding-row]`);
				await waitFor("[data-coding-session]");
				await waitGone(dot);
				assert.deepEqual(page.browser.errors, []);
			});

			it("the message field has the focus before text goes into it", async () => {
				await openSession();
				const field = `document.querySelector('${CHAT} [data-composer] [role="textbox"]')`;
				// The Mac app's WebKit types into a field that lost the focus but kept the caret; Chromium does not. So the
				// events that come before the text stand in for the keys.
				for (const event of [
					"new InputEvent('beforeinput', { bubbles: true })",
					"new ClipboardEvent('paste', { bubbles: true })",
				]) {
					await js(`${field}.blur()`);
					assert.equal(await js(`document.activeElement === ${field}`), false);
					await js(`void ${field}.dispatchEvent(${event})`);
					assert.equal(await js(`document.activeElement === ${field}`), true, event);
				}
				assert.deepEqual(page.browser.errors, []);
			});

			it("the bar's icon buttons have the box of the buttons at the sidebar's foot", async () => {
				await openSession();
				await page.browser.click(PANEL);
				await waitFor(APPS);
				await page.browser.click(`[data-frame-pin="${GRAPH}"]`);
				await waitFor(`[data-frame-pinned="${GRAPH}"]`);
				// The pointer away from every button: none is hovered.
				await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 450 });
				const foot = await drawn("[data-coding-things-switch]");
				console.log(`${look}: a foot button is ${JSON.stringify(foot)}`);
				assert.deepEqual(await drawn(SIDEBAR), foot);
				assert.deepEqual(await drawn(`[data-frame-pinned="${GRAPH}"]`), foot);
				// Pressed, as the foot's pressed button (Settings, while Pi's settings show) is.
				const panel = await drawn(PANEL);
				assert.equal(await attr(PANEL, "aria-pressed"), "true");
				await shot("boxes");
				await dark("boxes");
				await page.browser.click(`[data-frame-pin="${GRAPH}"]`);
				await page.browser.click(PANEL);
				await waitGone(APPS);
				assert.deepEqual(await drawn(PANEL), foot);
				await page.browser.click("[data-coding-pi-settings]");
				await waitAttr("[data-coding-pi-settings]", "data-coding-pi-settings", "on");
				await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 450 });
				assert.deepEqual(panel, await drawn("[data-coding-pi-settings]"));
				await shot("foot-pressed");
				await page.browser.click("[data-coding-pi-settings]");
				assert.deepEqual(page.browser.errors, []);
			});

			it("the chat alone in its group has no tab and no +, and the views beside it keep theirs", async () => {
				await openSession();
				// Alone: neither is laid out. In the app the band goes whole, so the chat starts at the card's top; in a
				// browser the band is the window's top row and stays, empty.
				assert.equal(await exists(CHAT_TAB), true);
				assert.equal(await box(CHAT_TAB), null);
				assert.equal(await box("[data-coding-add]"), null);
				const chat = (await box(CHAT))!;
				const card = (await box("[data-coding-app] > main"))!;
				const band = await box("[data-pane-tabs]");
				if (look === "app") {
					assert.equal(band, null);
					assert.ok(Math.abs(chat.top - card.top) <= 1, JSON.stringify({ chat, card }));
				} else {
					assert.ok(band !== null && band.top < 4 && chat.top >= band.bottom - 1, JSON.stringify({ band, chat }));
				}
				await shot("chat-alone");
				await dark("chat-alone");
				// A view beside it: its group has its tab and its "+"; the chat's own still has neither.
				await page.browser.click(PANEL);
				await waitFor(APPS);
				assert.notEqual(await box(pane("local.frame.apps")), null);
				assert.notEqual(await box(APPS_ADD), null);
				assert.equal(await box(CHAT_TAB), null);
				assert.equal(
					await js<number>(
						`[...document.querySelectorAll('[data-coding-add]')].filter((add) => add.getClientRects().length > 0).length`,
					),
					1,
				);
				await shot("chat-beside");
				await page.browser.click(PANEL);
				await waitGone(APPS);
				assert.deepEqual(page.browser.errors, []);
			});

			it("the right panel's toggle opens the launcher, which lists what the + menu offers and opens it in its place", async () => {
				await openSession();
				assert.equal(await attr(PANEL, "aria-pressed"), "false");
				// The toggle is the bar's last control, at the window's right edge.
				const toggle = (await box(PANEL))!;
				assert.ok(toggle.right > DESKTOP.width - 40 && toggle.top < 44, JSON.stringify(toggle));
				await page.browser.click(PANEL);
				await waitFor(APPS);
				await waitAttr(PANEL, "aria-pressed", "true");
				const [apps, views] = await listed();
				assert.deepEqual(apps, [TASKS, GRAPH]);
				// The rest is what Coding's "+" offers, in its order (the launcher itself is there too, not in its own list).
				await page.browser.click(APPS_ADD);
				await waitFor("[data-coding-add-item]");
				const menu = await js<string[]>(
					`[...document.querySelectorAll('[data-coding-add-item]')].map((item) => item.dataset.codingAddItem)`,
				);
				await page.browser.escape();
				assert.deepEqual(
					views,
					menu.filter((part) => part !== TASKS && part !== GRAPH),
				);
				assert.ok(views!.length >= 3, views!.join());
				const chat = (await box(CHAT))!;
				const launcher = (await box(APPS))!;
				assert.ok(chat.right < launcher.left, JSON.stringify({ chat, launcher }));
				await shot("launcher");
				await dark("launcher");
				// A press on a row: that view where the launcher was, the launcher gone.
				const place = (await box(pane("local.frame.apps")))!;
				await page.browser.click(row(GRAPH));
				await waitFor("[data-coding-session] [data-graph]");
				await waitGone(APPS);
				await waitGone(pane("local.frame.apps"));
				assert.deepEqual(
					await box(pane(GRAPH)),
					place && { ...(await box(pane(GRAPH)))!, left: place.left, top: place.top },
				);
				assert.equal(await attr(PANEL, "aria-pressed"), "true");
				await shot("app-open");
				assert.deepEqual(page.browser.errors, []);
			});

			it("the toggle hides the views beside the chat and shows them again as they were", async () => {
				const hidden = `document.querySelector('[data-coding-area] [data-pane-group][data-zoomed] [data-pane-tab="transcript"]') !== null`;
				await openSession();
				await waitFor(pane(GRAPH));
				// The graph has the focus (the launcher opened it): the toggle moves it to the chat, then hides.
				const before = (await box("[data-coding-session] [data-graph]"))!;
				const chat = (await box('[data-pane-body][data-pane="transcript"]'))!;
				await page.browser.click(PANEL);
				await page.browser.wait(hidden);
				await waitAttr(PANEL, "aria-pressed", "false");
				assert.equal(await attr("[data-coding-area]", "data-coding-area"), "transcript");
				// Out of sight, still open: the pane is in the page, laid out nowhere, and the chat has its room.
				assert.equal(await exists("[data-coding-session] [data-graph]"), true);
				assert.equal(await box("[data-coding-session] [data-graph]"), null);
				const wide = (await box('[data-pane-body][data-pane="transcript"]'))!;
				assert.ok(wide.width > chat.width + before.width - 8, JSON.stringify({ wide, chat, before }));
				assert.equal(wide.top, chat.top);
				await shot("hidden");
				// It is Pi's own arrangement, so a reload keeps it.
				await openSession();
				await page.browser.wait(hidden);
				await waitAttr(PANEL, "aria-pressed", "false");
				await page.browser.click(PANEL);
				await page.browser.wait(`!(${hidden})`);
				await waitAttr(PANEL, "aria-pressed", "true");
				assert.deepEqual(await box("[data-coding-session] [data-graph]"), before);
				// Hidden again, from a view that has the focus: the focus goes to the chat first (a step, so Back shows the
				// views again).
				await page.browser.click(`${pane(GRAPH)} [role="tab"]`);
				await page.browser.wait("location.pathname.endsWith('/~side/local.graph.pane')");
				await page.browser.click(PANEL);
				await page.browser.wait(hidden);
				await waitAttr(PANEL, "aria-pressed", "false");
				assert.equal(await attr("[data-coding-area]", "data-coding-area"), "transcript");
				await js("history.back()");
				await page.browser.wait(`!(${hidden})`);
				await waitAttr(PANEL, "aria-pressed", "true");
				// A view asked for shows the area too: the board, by its pin in the top bar (the chat's own group has no "+"
				// while the chat is alone in it). The pin is made in the launcher, from the "+" of the views' group.
				const launcher = async (beside: string) => {
					await page.browser.click(`[data-pane-group]:has([data-pane-tab="side:${beside}"]) [data-coding-add]`);
					await waitFor('[data-coding-add-item="local.frame.apps"]');
					await page.browser.click('[data-coding-add-item="local.frame.apps"]');
					await waitFor(APPS);
				};
				await launcher(GRAPH);
				await page.browser.click(`[data-frame-pin="${TASKS}"]`);
				await waitFor(`[data-frame-pinned="${TASKS}"]`);
				await page.browser.click(PANEL);
				await page.browser.wait(hidden);
				assert.equal(await box("[data-coding-add]"), null);
				await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
				await waitFor(pane(TASKS));
				await page.browser.wait(`!(${hidden})`);
				await waitAttr(PANEL, "aria-pressed", "true");
				// The board took the launcher's place: the launcher again, and the pin taken back.
				await launcher(TASKS);
				await page.browser.click(`[data-frame-pin="${TASKS}"]`);
				await waitGone("[data-frame-pinned]");
				// With only the launcher beside the chat, the toggle closes it: nothing is left to hide.
				for (const part of [GRAPH, TASKS]) {
					await page.browser.click(`${pane(part)} [role="tab"]`);
					await page.browser.click(`[data-pane-close="side:${part}"]`);
					await waitGone(pane(part));
				}
				await waitFor(APPS);
				await page.browser.click(PANEL);
				await waitGone(pane("local.frame.apps"));
				await waitAttr(PANEL, "aria-pressed", "false");
				assert.equal(await js<boolean>(hidden), false);
				assert.deepEqual(page.browser.errors, []);
			});

			it("a pinned app is a button beside the toggle, on a session and, with a full-screen form, off one", async () => {
				await openSession();
				assert.equal(await exists("[data-frame-pinned]"), false);
				await page.browser.click(PANEL);
				await waitFor(APPS);
				for (const part of [GRAPH, TASKS]) {
					assert.equal(await attr(`[data-frame-pin="${part}"]`, "aria-pressed"), "false");
					await page.browser.click(`[data-frame-pin="${part}"]`);
					await waitAttr(`[data-frame-pin="${part}"]`, "aria-pressed", "true");
					await waitFor(`[data-frame-pinned="${part}"]`);
				}
				// In the order pinned, immediately before the toggle, in the bar's row.
				const [graph, tasks, toggle] = [
					(await box(`[data-frame-pinned="${GRAPH}"]`))!,
					(await box(`[data-frame-pinned="${TASKS}"]`))!,
					(await box(PANEL))!,
				];
				assert.ok(
					graph.right <= tasks.left && tasks.right <= toggle.left,
					JSON.stringify({ graph, tasks, toggle }),
				);
				assert.ok(
					toggle.left - tasks.right < 16 && graph.top === toggle.top,
					JSON.stringify({ graph, tasks, toggle }),
				);
				await shot("pins");
				await dark("pins");
				// A press opens the app where the launcher was; another, while it is the pane shown, closes it.
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitFor("[data-coding-session] [data-graph]");
				await waitGone(APPS);
				await waitAttr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed", "true");
				assert.equal(await attr(`[data-frame-pinned="${TASKS}"]`, "aria-pressed"), "false");
				await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
				await waitFor("[data-coding-session] [data-tasks]");
				await waitAttr(`[data-frame-pinned="${TASKS}"]`, "aria-pressed", "true");
				await waitAttr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed", "false");
				await shot("pinned-open");
				await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
				await waitGone(pane(TASKS));
				await waitAttr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed", "true");
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGone(pane(GRAPH));
				await waitAttr(PANEL, "aria-pressed", "false");
				// Kept in this browser: a reload has them. With no session on the page only the graph has somewhere to open,
				// and no right panel is there to toggle.
				await page.open("/?app=pi.coding.app");
				await waitFor(`[data-frame-pinned="${GRAPH}"]`);
				assert.equal(await exists(`[data-frame-pinned="${TASKS}"]`), false);
				assert.equal(await exists(PANEL), false);
				assert.equal(await attr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed"), "false");
				await shot("pins-no-session");
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitFor("[data-graph-app]");
				await waitAttr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed", "true");
				await shot("pinned-whole");
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGone("[data-graph-app]");
				assert.equal(await js<string>("location.search"), "?app=pi.coding.app");
				// Unpinned from the launcher, the button goes.
				await openSession();
				await page.browser.click(PANEL);
				await waitFor(APPS);
				for (const part of [GRAPH, TASKS]) await page.browser.click(`[data-frame-pin="${part}"]`);
				await waitGone("[data-frame-pinned]");
				await page.browser.click(PANEL);
				await waitGone(APPS);
				assert.deepEqual(page.browser.errors, []);
			});

			/** The tabs of each group of the session's area, in order, the one that shows marked `*`. */
			const GROUPS = `[...document.querySelectorAll('[data-coding-area] [data-pane-group]')].map((group) => [...group.querySelectorAll('[data-pane-tab]')].map((tab) => tab.dataset.paneTab.replace('side:local.', '').replace('.pane', '') + (tab.hasAttribute('data-active') ? '*' : '')).join(' '))`;
			const waitGroups = (...expected: string[]) =>
				page.browser.wait(`JSON.stringify(${GROUPS}) === ${JSON.stringify(JSON.stringify(expected))}`);
			const LINE = "[data-coding-area] [data-pane-divider]";
			const GOES = '[data-frame-merge="goes"]';
			/** Pins Tasks and the graph (from the launcher, the first time), and opens Tasks beside the chat. */
			const pinned = async () => {
				await page.browser.click(PANEL);
				await waitFor(APPS);
				for (const part of [TASKS, GRAPH])
					if (!(await exists(`[data-frame-pinned="${part}"]`)))
						await page.browser.click(`[data-frame-pin="${part}"]`);
				await waitFor(`[data-frame-pinned="${GRAPH}"]`);
				await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
				await waitGone(APPS);
				await waitGroups("transcript*", "tasks*");
			};
			const closeAll = async () => {
				await page.browser.click("[data-pane-group]:has([data-pane-close]) [data-pane-group-menu]");
				const all = `[...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === 'Close all')`;
				await page.browser.wait(`${all} !== undefined`);
				await js(`${all}.click()`);
			};

			it("the line dragged far left makes the chat a tab before the others, which keep showing", async () => {
				await openSession();
				await pinned();
				const card = (await box("[data-coding-app] > main"))!;
				const chat = (await box(CHAT))!;
				// Not far enough: the two stay, and nothing fades.
				await page.browser.drag(LINE, card.left + 260, 500, async () => assert.equal(await exists(GOES), false));
				await waitGroups("transcript*", "tasks*");
				assert.ok((await box(CHAT))!.width < chat.width);
				// Far, and back before letting go: the same.
				await page.browser.drag(LINE, card.left + 90, 500, async () => {
					await waitFor(GOES);
					assert.equal(await exists(`${GOES} ${CHAT_TAB}`), true);
					await shot("merge-left");
					await dark("merge-left");
					await page.browser.call("Input.dispatchMouseEvent", {
						type: "mouseMoved",
						x: card.left + 400,
						y: 500,
						button: "left",
						buttons: 1,
					});
					await waitGone(GOES);
					await page.browser.call("Input.dispatchMouseEvent", {
						type: "mouseReleased",
						x: card.left + 400,
						y: 500,
						button: "left",
						buttons: 0,
						clickCount: 1,
					});
				});
				await waitGroups("transcript*", "tasks*");
				// The chat has the focus, as while a person writes in it: the board shows all the same.
				await page.browser.click(`${CHAT} [data-composer] [contenteditable], ${CHAT} [data-composer] textarea`);
				await waitAttr("[data-coding-area]", "data-coding-area", "transcript");
				await page.browser.drag(LINE, card.left + 90, 500);
				await waitGroups("transcript tasks*");
				await waitAttr("[data-coding-area]", "data-coding-area", `side:${TASKS}`);
				assert.equal(await exists("[data-frame-merge]"), false);
				assert.equal(await exists(LINE), false);
				const board = (await box("[data-coding-session] [data-tasks]"))!;
				assert.ok(board.width > card.width - 60, JSON.stringify({ board, card }));
				// Both tabs are there to press, and to drag; the chat's own can't close.
				assert.notEqual(await box(CHAT_TAB), null);
				assert.equal(await exists('[data-pane-close="transcript"]'), false);
				assert.equal(await exists(`[data-pane-close="side:${TASKS}"]`), true);
				await shot("merged-left");
				assert.deepEqual(page.browser.errors, []);
			});

			it("merged, an app opened is one more tab, and closing them all leaves the chat, the next one beside it", async () => {
				await waitFor(`[data-frame-pinned="${GRAPH}"]`);
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGroups("transcript tasks graph*");
				await page.browser.click(`${CHAT_TAB} [role="tab"]`);
				await waitGroups("transcript* tasks graph");
				// From the "+" too, where Pi would split.
				await page.browser.click("[data-coding-add]");
				await waitFor('[data-coding-add-item="local.frame.apps"]');
				await page.browser.click('[data-coding-add-item="local.frame.apps"]');
				await waitGroups("transcript tasks graph frame.apps*");
				await shot("merged-more");
				await closeAll();
				await waitGroups("transcript*");
				assert.equal(await box(CHAT_TAB), null);
				await waitAttr(PANEL, "aria-pressed", "false");
				// The chat is drawn on as it was: never out of sight in between.
				await js(`void (document.querySelector('${CHAT} [data-composer]').dataset.same = '')`);
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGroups("transcript*", "graph*");
				assert.equal(await exists(`${CHAT} [data-composer][data-same]`), true);
				await waitAttr(PANEL, "aria-pressed", "true");
				assert.deepEqual(page.browser.errors, []);
			});

			it("the line dragged far right makes the others tabs after the chat, and the toggle puts them back", async () => {
				await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
				await waitGroups("transcript*", "graph tasks*");
				const card = (await box("[data-coding-app] > main"))!;
				// Escape while the side is faded: nothing merges.
				await page.browser.drag(LINE, card.right - 60, 500, async () => {
					await waitFor(GOES);
					assert.equal(await exists(`${GOES} [data-pane-tab="side:${TASKS}"]`), true);
					await shot("merge-right");
					await page.browser.escape();
					await waitGone(GOES);
				});
				await waitGroups("transcript*", "graph tasks*");
				await page.browser.drag(LINE, card.right - 60, 500);
				await waitGroups("transcript* graph tasks");
				await waitAttr("[data-coding-area]", "data-coding-area", "transcript");
				assert.ok((await box(CHAT))!.width > card.width - 4);
				await waitAttr(PANEL, "aria-pressed", "false");
				await shot("merged-right");
				await page.browser.click(PANEL);
				await waitGroups("transcript*", "graph* tasks");
				await waitAttr(PANEL, "aria-pressed", "true");
				assert.ok((await box(CHAT))!.right < (await box(pane(GRAPH)))!.left);
				await shot("apart");
				// The toggle again hides what stands beside the chat, as before.
				await page.browser.click(PANEL);
				await waitAttr(PANEL, "aria-pressed", "false");
				await page.browser.click(PANEL);
				await waitAttr(PANEL, "aria-pressed", "true");
				assert.deepEqual(page.browser.errors, []);
			});

			it("merged, a tab dragged to a side of the content stands there again", async () => {
				const card = (await box("[data-coding-app] > main"))!;
				await page.browser.drag(LINE, card.left + 60, 500);
				await waitGroups("transcript graph* tasks");
				// The chat to the left.
				await page.browser.drag(`${CHAT_TAB} [role="tab"]`, card.left + 60, 500, () => shot("drag-chat-out"));
				await waitGroups("transcript*", "graph* tasks");
				const line = (await box(LINE))!;
				assert.ok(Math.abs(line.left - (card.left + card.width / 2)) < 4, JSON.stringify({ line, card }));
				// The board to the right, out of one area again: the graph stays a tab beside the chat's.
				await page.browser.drag(LINE, card.right - 60, 500);
				await waitGroups("transcript* graph tasks");
				await page.browser.drag(`${pane(TASKS)} [role="tab"]`, card.right - 60, 500);
				await waitGroups("transcript* graph", "tasks*");
				assert.deepEqual(page.browser.errors, []);
			});

			it("of three areas only the two beside the line merge, and the third keeps its width", async () => {
				const card = (await box("[data-coding-app] > main"))!;
				await page.browser.drag(`${pane(GRAPH)} [role="tab"]`, (await box(CHAT))!.right - 20, 500);
				await waitGroups("transcript*", "graph*", "tasks*");
				const chat = (await box(CHAT))!;
				await page.browser.drag('[data-coding-area] [data-pane-divider="1"]', chat.right + 40, 500, () =>
					waitFor(GOES),
				);
				await waitGroups("transcript*", "graph tasks*");
				const after = (await box(CHAT))!;
				assert.ok(Math.abs(after.width - chat.width) < 2, JSON.stringify({ chat, after }));
				// The middle one into the chat's, and closed there: the next app stands beside the chat, not over it.
				await page.browser.drag(`${pane(TASKS)} [role="tab"]`, card.right - 20, 500);
				await waitGroups("transcript*", "graph*", "tasks*");
				await page.browser.drag(LINE, (await box(`[data-pane-body][data-pane="side:${GRAPH}"]`))!.right - 40, 500);
				await waitGroups("transcript* graph", "tasks*");
				await page.browser.click(`${pane(GRAPH)} [role="tab"]`);
				await page.browser.click(`[data-pane-close="side:${GRAPH}"]`);
				await waitGroups("transcript*", "tasks*");
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGroups("transcript*", "graph*", "tasks*");
				assert.deepEqual(page.browser.errors, []);
			});
		} else {
			it("on a phone the toggle shows the launcher in the chat's place, and the chat again", async () => {
				await openSession();
				// Pi's own: ☰ for the sidebar, the account in the bar. Ours: no sidebar toggle, no account at a foot.
				assert.notEqual(await box("[data-coding-rail-open]"), null);
				assert.notEqual(await box("header[data-title-bar] [data-account]"), null);
				assert.equal(await exists(SIDEBAR), false);
				assert.equal(await exists("[data-frame-account]"), false);
				const toggle = (await box(PANEL))!;
				assert.ok(toggle.right <= PHONE.width && toggle.top < 60, JSON.stringify(toggle));
				assert.equal(await attr(PANEL, "aria-pressed"), "false");
				await shot("session");
				await page.browser.click(PANEL);
				await waitFor(APPS);
				await waitAttr(PANEL, "aria-pressed", "true");
				assert.deepEqual((await listed())[0], [TASKS, GRAPH]);
				await shot("launcher");
				await dark("launcher");
				await page.browser.click(`[data-frame-pin="${GRAPH}"]`);
				await waitFor(`[data-frame-pinned="${GRAPH}"]`);
				await shot("pinned");
				await page.browser.click(row(GRAPH));
				await waitFor("[data-coding-session] [data-graph]");
				await waitGone(APPS);
				await waitAttr(`[data-frame-pinned="${GRAPH}"]`, "aria-pressed", "true");
				await shot("app-open");
				// The toggle: the chat again, then the view it left.
				await page.browser.click(PANEL);
				await waitGone("[data-coding-session] [data-graph]");
				await waitAttr(PANEL, "aria-pressed", "false");
				await page.browser.click(PANEL);
				await waitFor("[data-coding-session] [data-graph]");
				await page.browser.click(`[data-frame-pinned="${GRAPH}"]`);
				await waitGone("[data-coding-session] [data-graph]");
				await waitAttr(PANEL, "aria-pressed", "false");
				// The drawer, by Pi's ☰.
				await page.browser.click("[data-coding-rail-open]");
				await waitFor("[data-coding-drawer]");
				await shot("drawer");
				assert.deepEqual(page.browser.errors, []);
			});
		}
	});
}
