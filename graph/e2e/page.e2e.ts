// The page on Pi Roam's own test server, in headless Chromium: the app and the pane drawn from real sessions (a
// scripted model), a screenshot of each state, and no error in the page's console.
//
// Not part of `node --test graph/test/`: it needs Pi Roam installed beside the bundle (`node_modules`), Node 26 and a
// Chromium (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 graph/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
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
	callAnswer,
	callsAnswer,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SessionGraph, type TurnRow } from "../own.ts";

const BUNDLE = process.env.GRAPH_E2E_BUNDLE;

let page: OpenedPage;
let folder: FolderPath;
let pi: WorkspaceId;
let home: WorkspaceId;
let fix: SessionId;
let notes: SessionId;
let refactor: SessionId;
let review: SessionId;

const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await page.server.client(page.as, context)).root(fn, context);

/** Sends `text` to `session`'s main conversation and waits until its turns pass `done`. */
async function say(session: SessionId, text: string, done: (rows: readonly TurnRow[]) => boolean): Promise<void> {
	await asOwner(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		const graph = await ctx.get(SessionGraph, { session });
		await until(graph.turns, done, within(`the turns of "${text}"`, ctx));
	});
}

const shot = (name: string) => page.browser.screenshot(join(SHOTS, `graph-${name}.png`));

before(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "graph-page-")));
	page = await openPage(
		{
			// With `GRAPH_E2E_BUNDLE` (the bundle's folder, under a name other than `graph`) the bundle's other plugins
			// load too: the graph in the bundle's own look.
			plugins: [TEST_MODEL_PROVIDER, join(import.meta.dirname, ".."), ...(BUNDLE === undefined ? [] : [BUNDLE])],
			as: machineOwner,
			viewport: DESKTOP,
		},
		context,
	);
	await page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: page.as.person } as const;
		pi = await things.pi({}, ctx);
		home = (await makeWorkspace(things, Project, { workspace: pi, name: "webshop", input: { folder }, by }, ctx))
			.workspace;
		const session = async (
			workspace: WorkspaceId,
			name: string,
			script: Parameters<typeof testModelProvider>[1]["script"],
		) => {
			const provider = await testModelProvider(page.server, { workspace, by: page.as, script }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			return sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: { model }, by }, ctx)).workspace,
			);
		};
		// Three rounds of calls, the second of two at once, then an answer; then a turn whose call runs for a while.
		fix = await session(home, "Fix login", [
			callAnswer("codemode", { code: "return 1" }),
			callsAnswer([
				{ tool: "codemode", args: { code: "return 2" } },
				{ tool: "read", args: { path: "no-such-file.ts" } },
			]),
			callAnswer("codemode", { code: "return 3" }),
			"The login works again.",
			callAnswer("bash", { command: "sleep 120" }),
			"Slept.",
		]);
		notes = await session(pi, "Notes", ["Here is your week."]);
		// A long turn: more calls than a card's parent shows at once.
		refactor = await session(home, "Refactor the cart", [
			...Array.from({ length: 12 }, (_, at) => callAnswer("codemode", { code: `return ${at}` })),
			"Refactored.",
		]);
		// A subagent: the main agent spawns it; one of the two then runs a slow call, the other answers.
		review = await session(home, "Review the diff", [
			callAnswer("codemode", {
				code: 'await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Review the diff of the cart." }); return "spawned";',
			}),
			callAnswer("bash", { command: "sleep 120" }),
			"On it.",
		]);
	}, context);
	const answered = (rows: readonly TurnRow[]) => rows.some((row) => row.turn.outcome === "answered");
	await say(notes, "Summarize my week", answered);
	await say(refactor, "Split the cart module", answered);
	await say(review, "Have the diff reviewed", (rows) => new Set(rows.map((row) => row.conversation)).size === 2);
	await say(fix, "The login button does nothing, please fix it", answered);
	// A second turn, left running: its call has no result yet.
	await say(fix, "Now wait for the deploy", (rows) =>
		rows.some((row) => row.turn.steps.some((step) => step.tool === "bash" && step.endedAt === null)),
	);
});

after(async () => {
	await page?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("the app draws every recent session, its details and the session beside", async () => {
	const { browser } = page;
	await page.open("/?app=local.graph.app");
	await browser.wait(`document.querySelectorAll('[data-graph-kind="tool"]').length > 0`);
	await browser.wait(`document.querySelector('[data-graph-kind="turn"][data-graph-status="running"]') !== null`);
	const labels = await browser.evaluate<string[]>(
		`[...document.querySelectorAll('[data-graph-node]')].map((node) => node.getAttribute('aria-label'))`,
	);
	assert.ok(labels.includes("Overview: Agents, Running"), labels.join("\n"));
	assert.ok(labels.includes("Project: webshop, Running"), labels.join("\n"));
	assert.ok(labels.includes("Project: Personal, Idle"), labels.join("\n"));
	assert.ok(labels.includes("Session: Fix login, Running"), labels.join("\n"));
	assert.ok(labels.includes("Session: Notes, Done"), labels.join("\n"));
	assert.ok(labels.includes("Turn: Now wait for the deploy, Running"), labels.join("\n"));
	assert.ok(labels.includes("Tool call: bash, Running"), labels.join("\n"));
	assert.ok(
		labels.includes("Subagent: reviewer, Running") || labels.includes("Subagent: reviewer, Done"),
		labels.join("\n"),
	);
	// The app shows a turn's newest calls; the pane all of them.
	assert.ok(labels.includes("Not shown: +6 earlier calls, Done"), labels.join("\n"));
	await shot("app-light");
	await browser.colorScheme("dark");
	await shot("app-dark");
	await browser.colorScheme("light");
	// A click: the details.
	await browser.click(`[data-graph-kind="tool"][data-graph-status="running"]`);
	await browser.wait(`document.querySelector('[data-graph-details]') !== null`);
	assert.match(await browser.text("[data-graph-details]"), /sleep 120/);
	await shot("app-details");
	// A double-click: the session beside the graph.
	await browser.evaluate(
		`document.querySelector('[data-graph-kind="session"][data-graph-status="running"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
	);
	await browser.wait(`document.querySelector('[data-graph-side]') !== null`);
	await browser.wait(`document.querySelector('[data-graph-side]').innerText.includes('Now wait for the deploy')`);
	await shot("app-beside");
	// Close chat: the graph alone again.
	await browser.click("[data-graph-close-side]");
	await browser.wait(`document.querySelector('[data-graph-side]') === null`);
	// The controls: zoom, fit, active only, the jump to running work and Escape.
	// The frame grew back: the fit follows it, a moment later.
	await browser.evaluate("new Promise((done) => setTimeout(done, 500))");
	const fitted = await browser.text("[data-graph-scale]");
	await browser.evaluate(`document.querySelector('[data-graph] [aria-label^="Zoom in"]').click()`);
	await browser.wait(`document.querySelector('[data-graph-scale]').textContent !== ${JSON.stringify(fitted)}`);
	await browser.evaluate(`document.querySelector('[data-graph] [aria-label^="Fit"]').click()`);
	await browser.wait(`document.querySelector('[data-graph-scale]').textContent === ${JSON.stringify(fitted)}`);
	await browser.click("[data-graph-jump]");
	await browser.wait(`document.querySelector('[data-graph-details]') !== null`);
	assert.match(await browser.text("[data-graph-details] h2"), /Fix login|Review the diff|reviewer/);
	await shot("app-jump");
	await browser.escape();
	await browser.wait(`document.querySelector('[data-graph-details]') === null`);
	await browser.evaluate(
		`[...document.querySelectorAll('[data-graph] button')].find((b) => b.textContent === 'Active only').click()`,
	);
	await browser.wait(`document.querySelector('[data-graph-node="s:${notes}"]') === null`);
	assert.equal(await browser.evaluate(`document.querySelector('[data-graph-node="s:${fix}"]') !== null`), true);
	await shot("app-active-only");
	await browser.evaluate(
		`[...document.querySelectorAll('[data-graph] button')].find((b) => b.textContent === 'Active only').click()`,
	);
	// The keys are Pi's commands: J jumps with no focus in the graph at all.
	await browser.evaluate("document.activeElement?.blur()");
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key: "j",
			code: "KeyJ",
			windowsVirtualKeyCode: 74,
			text: type === "keyDown" ? "j" : undefined,
		});
	await browser.wait(`document.querySelector('[data-graph-details]') !== null`);
	await browser.click("[data-graph-details] [aria-label='Close details']");
	// Read once, a session that answers again needs its reader: Notes is opened beside, closed, then asked.
	await browser.evaluate(
		`document.querySelector('[data-graph-node="s:${notes}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
	);
	await browser.wait(`document.querySelector('[data-graph-side]')?.innerText.includes('Here is your week.')`);
	await browser.click("[data-graph-close-side]");
	await browser.wait(`document.querySelector('[data-graph-side]') === null`);
	// Live: a turn begun while the page shows appears with no reload.
	await say(notes, "And next week?", (rows) =>
		rows.some((row) => row.turn.prompt === "And next week?" && row.turn.outcome === "answered"),
	);
	await browser.wait(
		`[...document.querySelectorAll('[data-graph-node]')].some((node) => node.getAttribute('aria-label').startsWith('Turn: And next week?'))`,
	);
	await browser.wait(
		`document.querySelector('[data-graph-node="s:${notes}"]').getAttribute('aria-label') === 'Session: Notes, Needs you'`,
	);
	await shot("app-needs-you");
	assert.deepEqual(browser.errors, []);
});

it("the pane draws one session with its last turns", async () => {
	const { browser } = page;
	await page.open(`/w/${pi}/${home}/${fix}/-/~side/local.graph.pane?app=pi.coding.app`);
	await browser.wait(`document.querySelectorAll('[data-graph-kind="turn"]').length === 2`);
	const labels = await browser.evaluate<string[]>(
		`[...document.querySelectorAll('[data-graph-node]')].map((node) => node.getAttribute('aria-label'))`,
	);
	assert.equal(labels[0], "Session: Fix login, Running");
	assert.ok(labels.includes("Turn: The login button does nothing, please fix it, Done"), labels.join("\n"));
	await shot("pane");
	assert.deepEqual(browser.errors, []);
});

it("the pane folds a long turn and unfolds it at a click", async () => {
	const { browser } = page;
	await page.open(`/w/${pi}/${home}/${refactor}/-/~side/local.graph.pane?app=pi.coding.app`);
	await browser.wait(`document.querySelectorAll('[data-graph-kind="tool"]').length === 8`);
	assert.equal(await browser.text('[data-graph-kind="more"]'), "+4 earlier stepsClick to show");
	await shot("pane-folded");
	await browser.click('[data-graph-kind="more"]');
	await browser.wait(`document.querySelectorAll('[data-graph-kind="tool"]').length === 12`);
	// Collapse, then Expand: the toolbar's buttons.
	await browser.evaluate(
		`[...document.querySelectorAll('[data-graph] button')].find((b) => b.textContent === 'Collapse').click()`,
	);
	await browser.wait(`document.querySelectorAll('[data-graph-kind="tool"]').length === 0`);
	await browser.evaluate(
		`[...document.querySelectorAll('[data-graph] button')].find((b) => b.textContent === 'Expand').click()`,
	);
	await browser.wait(`document.querySelectorAll('[data-graph-kind="tool"]').length === 12`);
	await shot("pane-unfolded");
	assert.deepEqual(browser.errors, []);
});

it("the pane hangs a subagent under the turn that spawned it", async () => {
	const { browser } = page;
	await page.open(`/w/${pi}/${home}/${review}/-/~side/local.graph.pane?app=pi.coding.app`);
	await browser.wait(`document.querySelector('[data-graph-kind="subagent"]') !== null`);
	const parent = await browser.evaluate<string>(
		`(() => { const id = document.querySelector('[data-graph-kind="subagent"]').dataset.graphNode; return id; })()`,
	);
	assert.match(parent, /^a:/);
	await browser.click('[data-graph-kind="subagent"]');
	await browser.wait(`document.querySelector('[data-graph-details]') !== null`);
	assert.match(await browser.text("[data-graph-details]"), /Review the diff of the cart\./);
	await shot("pane-subagent");
	// Its details' button, as a double-click: the subagent's own tab.
	await browser.evaluate(
		`[...document.querySelectorAll('[data-graph-details] button')].find((b) => b.textContent === 'Open subagent').click()`,
	);
	await browser.wait(`location.href.includes('pi.subagents')`);
	await shot("pane-subagent-opened");
	assert.deepEqual(browser.errors, []);
});
