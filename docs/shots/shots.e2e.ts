// Takes the README's pictures: the whole bundle on Pi Roam's own test server, in headless Chromium, with a staged
// demo (a project, its chats, tasks on the board, a session with tool calls and a subagent, plan limits, a checkout
// with made-up pipeline runs, and a made-up shop on localhost for Browser). The raw pictures go to `SHOTS_OUT` (else
// `/tmp/i-need-to-pi-shots/raw/`), the page drawn as the Mac app's (a title bar of its own, the app's controls' room
// kept free) at twice the size; `frame.py` beside this file then draws the Mac app's window around them and writes
// `docs/*.png`.
//
// Three cases film: a tour, the limits, and a comment on a page in Browser. They work the page as a person would and
// take a frame after each step (`film-*.png`, `limits-*.png` and `browser-*.png`, with `film.json`, `limits.json` and
// `browser.json`: how long each shows, where the pointer was, the caption and how close the camera is). `tour.py` makes
// `docs/tour.gif` of them, and the README's short ones, `docs/browser.webp`, `docs/unread.webp` and `docs/limits.webp`.
//
// Nothing of the bundle is changed: it is copied to a temporary folder, and there the Limits worker is given two
// made-up accounts to report (the real one asks Anthropic and OpenAI with the accounts signed in to Pi).
//
// Needs Pi Roam installed beside the bundle (`node_modules`), Pi's Node, git and a Chromium (`CHROMIUM_BIN`). The Browser
// plugin gets the Playwright and Chromium its own tests use (`browser/test/kit.ts`), fetched the first time, and the
// calendar's picture shows automations by the Automation plugin its tests use (`calendar/test/world.ts` says how to get it):
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=300000 docs/shots/shots.e2e.ts
//   python3 docs/shots/frame.py && python3 docs/shots/tour.py

import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir, userInfo } from "node:os";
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
	callAnswer,
	callsAnswer,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { givePlaywright, localServer } from "../../browser/test/kit.ts";
import { addDays, atMinutes } from "../../calendar/dates.ts";
import { copyAutomation, makeAutomation } from "../../calendar/test/world.ts";
import { Board } from "../../tasks/contract.ts";

const OUT = process.env.SHOTS_OUT ?? "/tmp/i-need-to-pi-shots/raw";
const BUNDLE = join(import.meta.dirname, "../..");
const PLUGINS = [
	"facelift",
	"framelift",
	"limits",
	"tasks",
	"calendar",
	"browser",
	"graph",
	"pipeline",
	"open-project",
	"pig",
	"talk",
	"version",
];

/** The window: the size most pictures are taken at, and one wide enough for the pipeline's panel at its full width. */
const VIEW = { width: 1440, height: 900, phone: false } as const;
const WIDE = { width: 1720, height: 960, phone: false } as const;
/**
 * The film's window: small, so its text stays readable in a README, and wide enough for the pipeline's panel at its
 * full width once the sidebar is folded away.
 */
const FILM = { width: 1440, height: 900, phone: false } as const;
type View = typeof VIEW | typeof WIDE | typeof FILM;

/** The room the Mac app's own controls take at the title bar's start (px): `frame.py` draws them there. */
const HOST = 300;
const SIDEBAR = 316;
/** The test server names its person after the machine's user: the pictures say "You" instead. */
const PERSON = userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const GRAPH = "local.graph.pane";
const TASKS = "local.tasks.pane";
const CALENDAR = "local.calendar.pane";
const PANEL = "[data-pipeline-panel]";
const TOGGLE = "[data-frame-panel-toggle]";

const RUN = "resume-0ac3";
const OLD = "20261224-012048-c54e";

/** A chair of the shop's, drawn. */
const chair = (wood: string, seat: string, back: string) =>
	`<svg viewBox="0 0 120 130" fill="none" stroke="${wood}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M34 74 26 122M86 74l8 48M42 74l-2 36M78 74l2 36"/>${back}<rect x="26" y="66" width="68" height="13" rx="6.5" fill="${seat}" stroke="none"/></svg>`;
const ROUND = '<path d="M34 68V40a26 26 0 0 1 52 0v28M60 14v52"/>';
const LADDER = '<path d="M34 68 30 14M86 68l4-54M32 24h56M33 42h54"/>';
const SHELL = '<path d="M32 68C18 22 40 12 60 12s42 10 28 56"/>';

/** The page the browser's pictures show: a shop that doesn't exist. It follows its `shop.css`, as a dev server's page does. */
const SHOP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Webshop</title><style>
* { box-sizing: border-box; margin: 0 }
body { min-height: 100vh; background: #f6f1e7; color: #2b2520; font: 15px/1.5 system-ui; -webkit-font-smoothing: antialiased }
header { display: flex; align-items: center; gap: 24px; padding: 22px 32px; font-size: 14px }
header b { margin-right: auto; font: 600 19px Georgia, serif } header span { opacity: .7 }
section { display: flex; align-items: center; margin: 4px 32px 28px; padding: 40px 36px; border-radius: 20px; background: #e9dcc5 }
section div { flex: 1 } section svg { width: 190px }
h1 { max-width: 300px; font: 500 42px/1.08 Georgia, serif; letter-spacing: -.02em } section p { margin: 14px 0 24px; max-width: 260px; opacity: .75 }
#shop { padding: 12px 22px; border: 0; border-radius: 99px; color: #fff; font: 500 14px system-ui; transition: background .3s }
main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 0 32px 32px }
article div { display: grid; place-items: center; height: 244px; margin-bottom: 12px; border-radius: 16px; background: #fffaf0 } article svg { height: 156px }
article b { display: block; font-weight: 500 } article span { opacity: .6 }
</style><style id="live"></style><script>
const follow = async () => { const css = await (await fetch("/shop.css")).text(); if (live.textContent !== css) live.textContent = css };
addEventListener("DOMContentLoaded", () => { follow(); setInterval(follow, 400) });
</script></head><body><header><b>Webshop</b><span>Chairs</span><span>Tables</span><span>Cart (2)</span></header>
<section><div><h1>Chairs worth sitting down for</h1><p>Solid oak, made one at a time. Yours for decades.</p><button id="shop">See the chairs</button></div>${chair("#7a4a26", "#c4552d", SHELL)}</section>
<main><article><div>${chair("#7a4a26", "#d9a441", ROUND)}</div><b>Arch</b><span>€240</span></article>
<article><div>${chair("#3d3a36", "#5d7a68", LADDER)}</div><b>Ladder</b><span>€190</span></article>
<article><div>${chair("#a87443", "#c4552d", SHELL)}</div><b>Shell</b><span>€310</span></article></main></body></html>`;

type Script = Parameters<typeof testModelProvider>[1]["script"];

/** A run's state file: `status` at `seconds`, with what `over` changes. */
function state(seconds: number, status: string, over: object = {}): object {
	const worker = (name: string, startedAgo: number, sign = 60) => ({
		thread_id: name,
		attempt_started_at: seconds - startedAgo,
		last_activity: seconds - sign,
		watchdog: {},
	});
	const accepted = (id: string) => ({ id, status: "accepted", attempt: 1, thread_id: null });
	const pending = (id: string) => ({ id, status: "pending", attempt: 0, thread_id: null });
	return {
		run_id: RUN,
		status,
		created_at: seconds - 3200,
		started_at: seconds - 3000,
		integration_branch: `pipeline/${RUN}`,
		settings: { limits: { lease_ttl_ticks: 2, tick_seconds: 60, permission_stall_minutes: 10 } },
		tasks: [
			accepted("share-model"),
			accepted("share-link"),
			accepted("share-copy"),
			accepted("share-icons"),
			{ id: "share-button", status: "building", attempt: 1, ...worker("pipeline-build-d0f6bdf7", 600) },
			{ id: "share-sheet", status: "building", attempt: 2, ...worker("pipeline-build-5f5ad98f", 240) },
			{ id: "share-toast", status: "reviewing", attempt: 1, ...worker("pipeline-review-12a2a543", 180) },
			pending("share-menu"),
			pending("share-keys"),
			pending("share-docs"),
			pending("goal-verification"),
		],
		...over,
	};
}

describe("the README's pictures", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let scratch: string;
	let folder: FolderPath;
	let pi: WorkspaceId;
	let home: WorkspaceId;
	const chats: Record<string, SessionId> = {};
	let shown: View = VIEW;
	/** The shop, on this computer, and its address. */
	let shop: Server;
	let shopUrl: string;

	const js = <T>(code: string) => page.browser.evaluate<T>(code);
	const waitFor = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const waitGone = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	/** Where the element the page's `expression` gives stands, in the page's px. */
	const found = (expression: string) =>
		js<{ x: number; y: number; width: number; height: number } | null>(
			`(() => { const e = ${expression}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`,
		);
	const box = (selector: string) => found(`document.querySelector(${JSON.stringify(selector)})`);
	/** The edge between the chat and the views beside it, where it stands; marked `data-shots-divider` to be dragged. */
	const divider = () =>
		found(
			`(() => { const edge = [...document.querySelectorAll('[data-pane-divider]')].find((e) => { const r = e.getBoundingClientRect(); return r.height > 200 && r.left > ${SIDEBAR}; }); edge?.setAttribute('data-shots-divider', ''); return edge ?? null; })()`,
		);
	const pointer = (x: number, y: number) =>
		page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
	const git = (cwd: string, ...args: string[]) =>
		execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", ...args], {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
		}).toString();
	const stateFile = (run: string) => join(folder, ".pipeline/runs", run, "state.json");
	const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await page.server.client(page.as, context)).root(fn, context);

	/** The page at `view`, drawn at twice the size. */
	const size = async (view: View) => {
		shown = view;
		await page.browser.size(view);
		await page.browser.call("Emulation.setDeviceMetricsOverride", {
			width: view.width,
			height: view.height,
			deviceScaleFactor: 2,
			mobile: false,
		});
	};

	/**
	 * What every picture has: the room of the Mac app's own controls kept free (the app draws its own Pi mark there, so
	 * the page's goes), the sidebar at one width, and the test server's model and person named as a demo's.
	 */
	const dress = async () => {
		await js(
			`document.documentElement.style.setProperty('--titlebar-area-x', '${HOST}px'), document.documentElement.style.setProperty('--titlebar-area-width', 'calc(100% - ${HOST}px)'), document.querySelector('[data-title-bar-home]')?.style.setProperty('display', 'none'), true`,
		);
		const sidebar = await box("[data-coding-sidebar]");
		// A collapsed sidebar has no edge to drag: it stays collapsed.
		if (sidebar !== null && Math.abs(sidebar.width - SIDEBAR) > 2 && (await box("[data-coding-splitter]")) !== null) {
			await page.browser.drag("[data-coding-splitter]", SIDEBAR, 450);
			await pause(200);
		}
		await js(
			`(() => { const person = new RegExp(${JSON.stringify(PERSON)}, 'i'); const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let node = walk.nextNode(); node; node = walk.nextNode()) { const text = node.nodeValue ?? ''; if (text.includes('faux-1') || text.includes('Faux') || person.test(text)) node.nodeValue = text.replace('faux-1', 'Demo model').replace('Faux', 'demo').replace(person, 'You'); else if (node.parentElement?.closest('[data-frame-account]') && text.trim().length === 1) node.nodeValue = 'Y'; } return true; })()`,
		);
	};

	/** Saves the page as `name`, or the part of it in `clip` (px of the page). */
	const shot = async (name: string, clip?: { x: number; y: number; width: number; height: number }) => {
		await dress();
		const { data } = (await page.browser.call("Page.captureScreenshot", {
			format: "png",
			...(clip === undefined ? {} : { clip: { ...clip, scale: 1 } }),
		})) as { readonly data: string };
		await mkdir(OUT, { recursive: true });
		await writeFile(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
	};
	const scheme = async (value: "light" | "dark") => {
		await page.browser.colorScheme(value);
		// The colours ease from one scheme to the other: the picture waits for them.
		await pause(500);
	};

	const address = (chat: string) => `/w/${pi}/${home}/${chats[chat]}?app=pi.coding.app`;
	const open = async (chat: string, said: string) => {
		await page.open(address(chat));
		await page.browser.wait(
			`document.querySelector('[data-coding-session]')?.innerText.includes(${JSON.stringify(said)}) === true`,
		);
		await dress();
		await pointer(700, 520);
	};

	/** Sends `text` to chat `chat`'s main conversation. */
	const say = (chat: string, text: string) =>
		asOwner(async (ctx) => {
			const session = chats[chat]!;
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session, conversation: main });
			await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});

	/**
	 * The demo's run in the states the pictures show: a name, the run's status, what the state file has otherwise, and
	 * how long ago it last ticked (s).
	 */
	const states = (): readonly (readonly [string, string, object, number])[] => {
		const seconds = Date.now() / 1000;
		const quiet = state(seconds - 360, "running") as { tasks: { id: string; [name: string]: unknown }[] };
		// Nobody ticks it, and a worker the pipeline already asked for a sign of life says nothing.
		const tasks = quiet.tasks.map((task) =>
			task.id === "share-sheet"
				? { ...task, attempt_started_at: seconds - 1500, last_activity: seconds - 1260, watchdog: { nudged: true } }
				: task,
		);
		const blocked = [
			...quiet.tasks.slice(0, 4),
			{ id: "share-button", status: "blocked", attempt: 3, reason: "review rejected: the button has no label" },
			...quiet.tasks
				.slice(5)
				.map((task) => ({ id: task.id, status: "blocked", attempt: 0, reason: "dependency_blocked" })),
		];
		const done = quiet.tasks.map((task) => ({ id: task.id, status: "accepted", attempt: 1 }));
		return [
			["running", "running", {}, 33],
			["stuck", "running", { tasks }, 360],
			["blocked", "blocked", { tasks: blocked }, 2 * 3600],
			["done", "completed", { tasks: done }, 3 * 3600],
		];
	};

	/** The pipeline's chat opened on the run as the state file now says it, once `settle` has arranged the page. */
	const fresh = async (status: string, over: object, ago: number, settle: () => Promise<void> = async () => {}) => {
		await writeFile(stateFile(RUN), JSON.stringify(state(Date.now() / 1000 - ago, status, over)));
		const then = new Date(Date.now() - ago * 1000);
		await utimes(stateFile(RUN), then, then);
		await open("share", "I'm watching it");
		await settle();
		await waitFor(PANEL);
		await page.browser.wait(`document.querySelector(${JSON.stringify(PANEL)}).innerText.includes('Unmerged')`);
		await pointer(shown.width / 2, shown.height / 2);
		await pause(300);
	};

	before(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "i-need-to-pi-shots-")));
		// The bundle, copied: its Limits worker reports two made-up accounts each time it looks.
		const bundle = join(scratch, "bundle");
		await mkdir(bundle);
		await cp(join(BUNDLE, "package.json"), join(bundle, "package.json"));
		for (const plugin of PLUGINS)
			await cp(join(BUNDLE, plugin), join(bundle, plugin), {
				recursive: true,
				filter: (source) => !/\/(test|e2e)(\/|$)/.test(source),
			});
		const automation = await copyAutomation(join(scratch, "automation"));
		const worker = join(bundle, "limits/worker.ts");
		const before = "\t\tfor (const { thing, ref, granted } of held) {";
		const source = await readFile(worker, "utf8");
		if (!source.includes(before)) throw new Error("shots: the Limits worker changed: its loop is not where it was");
		await writeFile(
			worker,
			source.replace(
				before,
				`		const hour = 3_600_000;
		const day = 24 * hour;
		await reports.report({ provider: "demo-claude", type: "anthropic", email: "you@example.com", plan: "Max", at: Date.now(), limits: [{ label: "Session (5h)", used: 34, resetsAt: Date.now() + 2 * hour + 12 * 60_000 }, { label: "Weekly", used: 72, resetsAt: Date.now() + 2 * day }, { label: "Weekly · Fable", used: 91, resetsAt: Date.now() + 2 * day }] }, context);
		await reports.report({ provider: "demo-codex", type: "openai-codex", email: "you@example.com", plan: "Pro", at: Date.now(), limits: [{ label: "Session (5h)", used: 12, resetsAt: Date.now() + 4 * hour }, { label: "Weekly", used: 58, resetsAt: Date.now() + 3 * day + 17 * hour }] }, context);
${before}`,
			),
		);
		// As the desktop apps' host bridge says of the window: a title bar of its own, never a row shared with the app.
		const bar = join(scratch, "separate-bar");
		await mkdir(bar);
		await writeFile(
			join(bar, "plugin.json"),
			JSON.stringify({
				name: "test.separate-bar",
				version: "0.0.1",
				title: "Separate bar",
				description: "Says the window has a title bar of its own.",
				requires: ["pi.chrome"],
			}),
		);
		await writeFile(
			join(bar, "web.tsx"),
			[
				'import { defineFacet } from "@earendil-works/pi-roam/v1";',
				'import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";',
				"export default defineFacet((_host, self) => {",
				"	self.contribute(HostNeedsSeparateBar, true);",
				"});",
			].join("\n"),
		);

		// The project's checkout: a commit, an earlier run's leftovers, and a run under way.
		folder = ids.folder(join(scratch, "webshop"));
		await mkdir(folder);
		git(folder, "init", "-q", "-b", "main");
		await writeFile(join(folder, "README.md"), "# Webshop\n");
		await writeFile(join(folder, ".git/info/exclude"), ".pipeline\n");
		await writeFile(join(folder, "shop.css"), "#shop {\n\tbackground: #8f8b84;\n}\n");
		git(folder, "add", "README.md", "shop.css");
		git(folder, "commit", "-q", "-m", "start");
		const runs = join(folder, ".pipeline/runs");
		await mkdir(join(runs, OLD, "worktrees"), { recursive: true });
		await mkdir(join(runs, RUN, "worktrees"), { recursive: true });
		await writeFile(join(folder, ".pipeline/project.json"), JSON.stringify({ project_id: "roam" }));
		const commits = async (tree: string, count: number) => {
			for (let at = 0; at < count; at++) {
				await writeFile(join(tree, `accepted-${at}.txt`), `${at}\n`);
				git(tree, "add", "-A");
				git(tree, "commit", "-q", "-m", `accepted ${at}`);
			}
		};
		const old = join(runs, OLD, "worktrees/integration-7c1e");
		git(folder, "worktree", "add", "-q", "-b", `pipeline/${OLD}`, old);
		await commits(old, 2);
		for (const name of ["build-cart-totals-2", "review-cart-totals-2"])
			git(folder, "worktree", "add", "-q", "--detach", join(runs, OLD, "worktrees", name));
		await writeFile(stateFile(OLD), JSON.stringify({ run_id: OLD, status: "blocked", created_at: 1, tasks: [] }));
		const earlier = new Date(Date.now() - 26 * 60 * 60_000);
		await utimes(stateFile(OLD), earlier, earlier);
		await utimes(join(runs, OLD), earlier, earlier);
		const integration = join(runs, RUN, "worktrees/integration-1ee9");
		git(folder, "worktree", "add", "-q", "-b", `pipeline/${RUN}`, integration);
		await commits(integration, 4);
		for (const name of ["build-share-button-1", "build-share-sheet-2", "review-share-toast-1"])
			git(folder, "worktree", "add", "-q", "--detach", join(runs, RUN, "worktrees", name));
		await writeFile(join(runs, RUN, "tasks.json"), "{}");
		await writeFile(stateFile(RUN), JSON.stringify(state(Date.now() / 1000, "running")));

		shop = createServer(async (request, response) => {
			const css = request.url === "/shop.css";
			const body = css ? await readFile(join(folder, "shop.css")) : SHOP;
			response.setHeader("content-type", css ? "text/css" : "text/html");
			response.end(body);
		});
		await new Promise<void>((done) => shop.listen(0, "localhost", done));
		const at = shop.address();
		if (at === null || typeof at === "string") throw new Error("shots: the shop has no address");
		shopUrl = `http://localhost:${at.port}/`;

		page = await openPage(
			{
				...localServer,
				plugins: [TEST_MODEL_PROVIDER, bundle, automation, bar],
				as: machineOwner,
				viewport: VIEW,
				colorScheme: "dark",
			},
			context,
		);
		await givePlaywright(join(page.server.dataDir, "forktheseguys.browser"));
		await size(VIEW);
		await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			pi = await things.pi({}, ctx);
			home = (await makeWorkspace(things, Project, { workspace: pi, name: "Webshop", input: { folder }, by }, ctx))
				.workspace;
			const session = async (workspace: WorkspaceId, name: string, script: Script) => {
				const provider = await testModelProvider(page.server, { workspace, by: page.as, script }, context);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				return sessionOf(
					(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: { model }, by }, ctx))
						.workspace,
				);
			};
			// Listed newest first: made in the order the sidebar shows them from its foot up.
			chats.header = await session(home, "Fix the header", [
				callAnswer("codemode", {
					code: `await tools.forktheseguys__browser__tools__navigate({ url: "${shopUrl}" }); return "open";`,
				}),
				"The header is one quiet line now, and the shop is open beside us. Press **Comment** and click what should change next.",
				callAnswer("edit", { path: "shop.css", edits: [{ oldText: "#8f8b84", newText: "#c4552d" }] }),
				"Done. The button has the chair's orange now.",
			]);
			chats.notes = await session(home, "Write the release notes", ["Done."]);
			chats.login = await session(home, "Fix login", [
				callAnswer("codemode", { code: "return 1" }),
				callsAnswer([
					{ tool: "codemode", args: { code: "return 2" } },
					{ tool: "read", args: { path: "src/login.ts" } },
				]),
				callAnswer("codemode", {
					code: 'try { await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Review the login fix." }); } catch {} return "asked";',
				}),
				callAnswer("bash", { command: "sleep 2" }),
				"The login works again. The button's handler was never attached after the last refactor; it is now, and a test holds it.",
			]);
			chats.share = await session(home, "Add a share button", [
				[
					// Short lines: the film's closer look at the panel shows the chat's right half, and no line reaches it.
					"The plan passed my audit: the run is going.",
					"",
					"- **Tasks:** 11, the last one checks the goal",
					"- **Builders:** three at once, a worktree each",
					"- **Branch:** `pipeline/resume-0ac3`",
					"",
					"I'm watching it. I'll tell you when it ends.",
				].join("\n"),
			]);
			chats.build = await session(home, "Check the build", [
				[
					"Finished, and the build is green.",
					"",
					"- **Tests:** 128 passed, none skipped",
					"- **Types:** no errors",
					"- **Size:** 4 KB smaller than last week",
					"",
					"One thing to look at before you ship: `header.css` still has an unused rule. Want me to remove it?",
				].join("\n"),
			]);
			chats.week = await session(pi, "Plan the week", ["Done."]);
			chats.meeting = await session(pi, "Summarize the meeting notes", ["Done."]);
		}, context);
		await asOwner(async (ctx) => {
			const board = await ctx.get(Board, {});
			const add = (title: string, column: string, priority = "none") =>
				board.add({ title, column, priority } as Parameters<typeof board.add>[0], ctx);
			await add("Dark mode for the invoice page", "backlog", "low");
			await add("Rate-limit the search endpoint", "backlog", "medium");
			await add("Share button on product pages", "in-progress", "high");
			await add("Remove the header's unused rule", "in-progress");
			await add("Upgrade the payment SDK", "blocked", "urgent");
			await add("Release notes for 2.4", "review", "medium");
			await add("Login button does nothing", "done", "high");
			await add("Check the build", "done");
		});
		await say("build", "Check the build");
		await say("login", "The login button does nothing");
		await say("share", "/pipeline Add a share button");
	});

	after(async () => {
		await page?.close(context);
		shop?.closeAllConnections();
		shop?.close();
		await rm(scratch, { recursive: true, force: true });
	});

	it("the look, dark and light, and the limits", async () => {
		await open("build", "Want me to remove it?");
		// The rings come once a worker has looked for the limits.
		await waitFor("[data-limits-ring]");
		await shot("hero-dark");
		await scheme("light");
		await shot("hero-light");
		// A ring pointed at: every limit, and when it starts again.
		for (const value of ["light", "dark"] as const) {
			await scheme(value);
			const ring = (await box("[data-limits-ring]"))!;
			await pointer(ring.x + ring.width / 2, ring.y + ring.height / 2);
			await waitFor("[data-limits-card]");
			await pause(500);
			const card = (await box("[data-limits-card]"))!;
			const top = Math.max(0, card.y - 24);
			await shot(`limits-${value}`, { x: 0, y: top, width: card.x + card.width + 28, height: VIEW.height - top });
			await pointer(700, 520);
			await waitGone("[data-limits-card]");
		}
	});

	it("the apps beside the chat, the board there and the graph", async () => {
		await open("build", "Want me to remove it?");
		await page.browser.click(TOGGLE);
		await waitFor("[data-coding-session] [data-frame-apps]");
		for (const part of [TASKS, GRAPH]) await page.browser.click(`[data-frame-pin="${part}"]`);
		await waitFor(`[data-frame-pinned="${GRAPH}"]`);
		await pointer(700, 520);
		await pause(300);
		await shot("apps-dark");
		// A chat in the sidebar pointed at: its Archive button.
		const row = (await box("[data-coding-places] [data-coding-item-of=session]:nth-of-type(4)"))!;
		await pointer(row.x + row.width - 60, row.y + row.height / 2);
		await pause(400);
		await shot("sidebar-dark", { x: 0, y: 52, width: SIDEBAR + 12, height: 430 });
		await pointer(700, 520);
		// The board beside the chat, opened from its button in the top bar: the window wider and the board's side drawn
		// out, so its five columns show.
		await size(WIDE);
		await page.browser.click(`[data-frame-pinned="${TASKS}"]`);
		await waitFor('[data-coding-session] [data-tasks="ready"]');
		await dress();
		await divider();
		await page.browser.drag("[data-shots-divider]", SIDEBAR + 8 + 440, 480);
		await pointer(540, 620);
		await pause(400);
		await shot("tasks-dark");
		// The chat alone again, for the pictures after this one.
		await page.browser.click(`[data-pane-close="side:${TASKS}"]`);
		await waitGone("[data-coding-session] [data-tasks-pane]");
		await size(VIEW);
		// The graph whole: every session, its turns, their calls and subagents.
		await page.open("/?app=local.graph.app");
		await waitFor("[data-graph-kind]");
		// Its first picture waits for every session's facts, then fits itself.
		await pause(3500);
		await pointer(700, 860);
		await shot("graph-dark");
	});

	it("the calendar beside the chat, five days of tasks and automations", async () => {
		const at = (days: number, hours: number) => atMinutes(addDays(new Date(), days), hours * 60);
		await asOwner(async (ctx) => {
			const board = await ctx.get(Board, {});
			for (const [title, days, hours, minutes, column] of [
				["Answer Kim", 0, 9, 45, "done"],
				["Remove the unused rule", 0, 10.5, 60, "backlog"],
				["Try the new search", 0, 14, 90, "backlog"],
				["Plan the week", 1, 9, 60, "backlog"],
				["Dark mode for invoices", 1, 10.5, 150, "backlog"],
				["Call with Kim", 1, 14.5, 45, "backlog"],
				["Share button", 2, 11, 120, "backlog"],
				["Test on a phone", 2, 14, 60, "backlog"],
				["Upgrade the payment SDK", 3, 9.5, 150, "backlog"],
				["Write release notes", 3, 13.5, 75, "backlog"],
				["Ship 2.4", 4, 10, 60, "backlog"],
			] as const)
				await board.add({ title, column, plan: { start: at(days, hours), minutes } }, ctx);
		});
		await makeAutomation(page, chats.build!, "Look through issues", { first: at(1, 13), every: 1440 });
		await makeAutomation(page, chats.build!, "Weekly report", { first: at(4, 13), every: 10_080 });
		await size(WIDE);
		await page.open(`/w/${pi}/${home}/${chats.build}/-/~side/${CALENDAR}?app=pi.coding.app`);
		await waitFor("[data-calendar-pane] [data-calendar-item]");
		await dress();
		await divider();
		await page.browser.drag("[data-shots-divider]", SIDEBAR + 8 + 400, 480);
		await js(`(document.querySelector("[data-calendar-grid]").parentElement.focus(), true)`);
		for (const type of ["keyDown", "keyUp"])
			await page.browser.call("Input.dispatchKeyEvent", {
				type,
				key: "5",
				code: "Digit5",
				windowsVirtualKeyCode: 53,
			});
		await page.browser.wait(`document.querySelectorAll("[data-calendar-day]").length === 5`);
		await pointer(420, 760);
		await pause(600);
		await shot("calendar-dark");
	});

	it("the pipeline's panel, in every state", async () => {
		await size(WIDE);
		const panel = async (name: string) => {
			const at = (await box(PANEL))!;
			// The panel stands 16 px from the card's top and right edges: the picture keeps inside them.
			await shot(name, { x: at.x - 20, y: at.y - 14, width: at.width + 34, height: at.height + 34 });
		};
		for (const [name, status, over, ago] of states()) {
			await fresh(status, over, ago);
			await panel(`panel-${name}`);
			if (name !== "running") continue;
			await shot("pipeline-dark");
			await page.browser.click(`${PANEL} [data-pipeline-row="worktrees"]`);
			await waitFor(`${PANEL} [data-pipeline-row="tree:${RUN}/integration-1ee9"]`);
			await pointer(700, 520);
			await pause(200);
			await panel("panel-worktrees");
		}
	});

	/**
	 * What the picture shows of the scene, the window on its meadow: `zoom` is how many times closer than the whole
	 * scene it is, `x` and `y` the page's px at its top left. Below 0 or past the page's end is the meadow: a closer
	 * camera keeps the window's edge and some of it in the picture.
	 */
	type Camera = { readonly x: number; readonly y: number; readonly zoom: number };
	const whole: Camera = { x: 0, y: 0, zoom: 1 };
	const one = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
	const withText = (selector: string, text: string, inside = "") =>
		`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.innerText.includes(${JSON.stringify(text)}))${inside === "" ? "" : `?.querySelector(${JSON.stringify(inside)})`}`;
	/** A film: `name-*.png`, one for each frame, and `name.json`, what `tour.py` makes a picture of them by. */
	const filming = (name: string) => {
		const film: object[] = [];
		let at = { x: 800, y: 500 };
		let down = false;
		let scene = { title: "", text: "", camera: whole, ease: false };
		let look: "dark" | "light" = "dark";
		/** One frame of the film, shown for `ms`; `moving`: the pointer alone moved since the last one. */
		const take = async (ms: number, how: { readonly click?: boolean; readonly moving?: boolean } = {}) => {
			if (how.moving !== true) await dress();
			const { data } = (await page.browser.call("Page.captureScreenshot", {
				format: "png",
				optimizeForSpeed: true,
			})) as { readonly data: string };
			const file = `${name}-${String(film.length).padStart(3, "0")}.png`;
			await writeFile(join(OUT, file), Buffer.from(data, "base64"));
			film.push({ file, ms, x: at.x, y: at.y, click: how.click === true, look, ...scene });
		};
		/** What the frames from here on are named, and their camera; `ease`: it moves there, where else it cuts. */
		const caption = (title: string, text: string, camera: Camera = whole, ease = false) => {
			scene = { title, text, camera, ease };
		};
		/**
		 * The pointer eased to (`x`, `y`) over `ms`, a frame each 60 ms. With `to` the camera goes there along with it, a
		 * frame each 40 ms: it grows by the same part of itself each time, around one point. The pointer may set out later
		 * than the camera, once `late` of the way is done.
		 */
		const glide = async (x: number, y: number, ms = 480, to?: Camera, late = 0) => {
			const from = at;
			const { camera: seen } = scene;
			const every = to === undefined ? 60 : 40;
			const steps = Math.max(2, Math.round(ms / every));
			const ease = (part: number) => part * part * (3 - 2 * part);
			for (let step = 1; step <= steps; step++) {
				const eased = ease(step / steps);
				const gone = ease(Math.max(0, (step / steps - late) / (1 - late)));
				at = { x: from.x + (x - from.x) * gone, y: from.y + (y - from.y) * gone };
				if (to !== undefined) {
					const zoom = seen.zoom * (to.zoom / seen.zoom) ** eased;
					const way = (1 / zoom - 1 / seen.zoom) / (1 / to.zoom - 1 / seen.zoom);
					const between = (a: number, b: number) => a + (b - a) * way;
					scene = { ...scene, camera: { x: between(seen.x, to.x), y: between(seen.y, to.y), zoom }, ease: false };
				}
				await page.browser.call("Input.dispatchMouseEvent", {
					type: "mouseMoved",
					...at,
					...(down ? { button: "left", buttons: 1 } : {}),
				});
				await pause(30);
				await take(every, { moving: true });
			}
		};
		const onto = async (expression: string, ms?: number, dx = 0, dy = 0) => {
			const to = (await found(expression))!;
			await glide(to.x + to.width / 2 + dx, to.y + to.height / 2 + dy, ms);
		};
		const button = (type: "mousePressed" | "mouseReleased", which: "left" | "right" = "left") =>
			page.browser.call("Input.dispatchMouseEvent", {
				type,
				...at,
				button: which,
				buttons: type === "mouseReleased" ? 0 : which === "left" ? 1 : 2,
				clickCount: 1,
			});
		/** A press where the pointer is: a frame that shows it, then the press. */
		const press = async () => {
			await take(110, { click: true });
			await button("mousePressed");
			await button("mouseReleased");
		};
		/** The button held from here on, for a glide that drags; and let go. */
		const grab = async () => {
			await take(110, { click: true });
			await button("mousePressed");
			down = true;
		};
		const drop = async () => {
			await button("mouseReleased");
			down = false;
		};
		/** Another page, the pointer where the film left it: a cut. */
		const go = async (url: string, ready: string) => {
			await page.open(url);
			await page.browser.wait(ready);
			await dress();
			await pointer(at.x, at.y);
		};
		return {
			take,
			caption,
			glide,
			onto,
			button,
			press,
			grab,
			drop,
			go,
			/** The pointer put somewhere, unseen. */
			put: async (x: number, y: number) => {
				at = { x, y };
				await pointer(x, y);
			},
			/** The page in another look from here on. */
			wear: async (value: "dark" | "light") => {
				look = value;
				await scheme(value);
			},
			end: () =>
				writeFile(
					join(OUT, `${name}.json`),
					JSON.stringify({ width: FILM.width, height: FILM.height, frames: film }, null, "\t"),
				),
		};
	};

	it("the tour, filmed", async () => {
		const { take, caption, glide, onto, button, press, grab, drop, go, put, wear, end } = filming("film");
		const said = (text: string) =>
			`document.querySelector('[data-coding-session]')?.innerText.includes(${JSON.stringify(text)}) === true`;
		const exists = (selector: string) => js<boolean>(`${one(selector)} !== null`);
		const expanded = () =>
			js<string | null>(`${one("[data-frame-sidebar-toggle]")}?.getAttribute('aria-expanded') ?? null`);
		const sidebar = async (open: boolean) => {
			if ((await expanded()) === String(open)) return;
			await page.browser.click("[data-frame-sidebar-toggle]");
			await page.browser.wait(`${one("[data-frame-sidebar-toggle]")}?.getAttribute('aria-expanded') === '${open}'`);
			await pause(500);
		};

		await size(FILM);
		await scheme("dark");
		await open("build", "Want me to remove it?");
		// The list of apps is still open from the pictures before: the film starts with no pins and the chat alone.
		if (!(await exists("[data-coding-session] [data-frame-apps]"))) {
			await page.browser.click(TOGGLE);
			await waitFor("[data-coding-session] [data-frame-apps]");
		}
		for (const part of [TASKS, GRAPH])
			if (await exists(`[data-frame-pinned="${part}"]`)) {
				await page.browser.click(`[data-frame-pin="${part}"]`);
				await waitGone(`[data-frame-pinned="${part}"]`);
			}
		await page.browser.click(TOGGLE);
		await waitGone("[data-coding-session] [data-frame-apps]");
		await waitFor("[data-limits-ring]");
		await put(800, 500);
		await pause(500);

		// The look, and a chat in the sidebar pointed at.
		caption("I need to Pi", "A calm, clean look for Pi Roam");
		await take(1300);
		const notes = (await found(
			withText("[data-coding-places] [data-coding-item-of=session]", "Write the release notes"),
		))!;
		await glide(notes.x + notes.width - 120, notes.y + notes.height / 2 + 3, 600);
		await pause(350);
		await take(900);

		// A chat marked as unread, from its menu: its dot is back. Closer: the sidebar, the whole menu above the caption.
		const list: Camera = { x: -44, y: -8, zoom: 1.9 };
		caption("Mark as unread", "Right-click a chat you want to come back to", list, true);
		await take(200);
		const back = (await found(withText("[data-coding-places] [data-coding-item-of=session]", "Fix login")))!;
		await glide(back.x + 120, back.y + back.height / 2 + 3, 360);
		await take(110, { click: true });
		await button("mousePressed", "right");
		await button("mouseReleased", "right");
		const mark = withText('[data-coding-context-menu] [role="menuitem"]', "Mark as unread");
		await page.browser.wait(`(${mark}) !== undefined`);
		await pause(300);
		await take(700);
		await onto(mark, 300);
		await press();
		await waitGone("[data-coding-context-menu]");
		await waitFor('[data-coding-places] [data-session-mark="unread"]');
		await glide(back.x + 170, back.y + back.height * 3, 240);
		await pause(300);
		await take(1300);

		// The limits, closer: the window's bottom left corner, its bottom edge as far above the caption as in the whole.
		const foot: Camera = { x: -44, y: FILM.height - 397, zoom: 2.4 };
		caption("Limits", "How much of your Claude and Codex plans is used", foot, true);
		await take(200);
		await onto(one('[data-limits-ring="anthropic"]'), 480, 4, 5);
		await waitFor("[data-limits-card]");
		await pause(450);
		await take(1500);
		await onto(one('[data-limits-ring="openai-codex"]'), 240, 4, 5);
		await page.browser.wait(`${one("[data-limits-card]")}?.innerText.includes('Codex') === true`);
		await pause(450);
		await take(1400);

		// Another chat, the list of apps beside it, two of them pinned, and one opened from the top bar.
		caption("Apps beside the chat", "Open one next to any chat, or pin it to the top bar", whole, true);
		const login = (await found(withText("[data-coding-places] [data-coding-item-of=session]", "Fix login")))!;
		await glide(login.x + 130, login.y + login.height / 2 + 3, 540);
		await waitGone("[data-limits-card]");
		await press();
		await page.browser.wait(said("The login button does nothing"));
		await pause(700);
		await take(1000);
		await onto(one(TOGGLE), 600);
		await press();
		await waitFor("[data-coding-session] [data-frame-apps]");
		await pause(350);
		await take(800);
		for (const part of [GRAPH, TASKS]) {
			await onto(one(`[data-frame-pin="${part}"]`), part === GRAPH ? 480 : 200);
			await press();
			await waitFor(`[data-frame-pinned="${part}"]`);
			await pause(250);
			await take(500);
		}
		caption("Agent Graph", "What a chat's agent did, as it happens");
		await onto(one(`[data-frame-pinned="${GRAPH}"]`), 480);
		await press();
		await waitFor("[data-coding-session] [data-graph-kind]");
		await pause(3500);
		await take(1900);

		// The board, opened from its button in the top bar where the graph was; its side drawn out; and a session
		// started from a card.
		caption("Tasks", "One board for you and your agents, beside the chat");
		await onto(one(`[data-frame-pinned="${TASKS}"]`), 300);
		await press();
		await waitFor('[data-coding-session] [data-tasks="ready"]');
		await pause(450);
		await take(1000);
		const edge = (await divider())!;
		await glide(edge.x + edge.width / 2, FILM.height / 2, 540);
		await grab();
		await glide(SIDEBAR + 8 + 400, FILM.height / 2, 600);
		await drop();
		await pause(400);
		await take(900);
		const card = (inside: string) => withText("[data-tasks-card]", "Rate-limit the search endpoint", inside);
		await onto(card("[data-tasks-start]"), 600);
		await press();
		await page.browser.wait(`(${card("[data-tasks-session]")}) != null`);
		await pause(600);
		caption("Tasks", "Start a session from a card: it says how the chat stands");
		await take(1000);
		await pause(3000);
		await take(1100);

		// The line between the two dragged to the edge: one area with tabs. The chat's tab dragged out: two again.
		caption("Two areas into one", "Drag the line to the edge: the chat becomes a tab");
		const line = (await divider())!;
		await glide(line.x + line.width / 2, FILM.height / 2, 480);
		await take(400);
		await grab();
		await glide(SIDEBAR + 8 + 70, FILM.height / 2, 780);
		await waitFor("[data-frame-merge]");
		await pause(250);
		await take(1100);
		await drop();
		await page.browser.wait(`document.querySelectorAll('[data-coding-area] [data-pane-group]').length === 1`);
		await pause(400);
		await take(1700);
		caption("Two areas into one", "Drag its tab out, and they are side by side again");
		await onto(one('[data-pane-tab="transcript"]'), 480);
		await grab();
		await glide(SIDEBAR + 8 + 110, FILM.height / 2, 720);
		await pause(150);
		await take(900);
		await drop();
		await page.browser.wait(`document.querySelectorAll('[data-coding-area] [data-pane-group]').length === 2`);
		await pause(500);
		await take(1700);

		// Every session's graph, and what one card did.
		caption("Agent Graph", "Every session, turn, tool call and subagent");
		await go("/?app=local.graph.app", `${one("[data-graph-kind]")} !== null`);
		await pause(3500);
		await take(1300);
		await onto(withText("[data-graph-node]", "reviewer"), 600);
		await press();
		await waitFor("[data-graph-details]");
		await pause(600);
		await take(1700);

		// The pipeline's chat: the sidebar folded away gives the panel its room; a list unfolded; then every state, closer.
		const [[, status, over, ago], ...later] = states() as [
			readonly [string, string, object, number],
			...(readonly [string, string, object, number])[],
		];
		await writeFile(stateFile(RUN), JSON.stringify(state(Date.now() / 1000 - ago, status, over)));
		caption("Pipeline", "What a run is doing, in the free space right of the chat");
		await go(address("share"), said("I'm watching it"));
		await pause(500);
		await take(900);
		await onto(one("[data-frame-sidebar-toggle]"), 600);
		await press();
		await page.browser.wait(`${one("[data-frame-sidebar-toggle]")}?.getAttribute('aria-expanded') === 'false'`);
		await waitFor(PANEL);
		await page.browser.wait(`${one(PANEL)}.innerText.includes('Unmerged')`);
		await pause(700);
		await take(1500);
		caption("Pipeline", "Every worktree it made, and what is still unmerged");
		await onto(one(`${PANEL} [data-pipeline-row="worktrees"]`), 600, -40);
		await press();
		await waitFor(`${PANEL} [data-pipeline-row="tree:${RUN}/integration-1ee9"]`);
		await pause(350);
		await take(1700);
		await press();
		await waitGone(`${PANEL} [data-pipeline-row="tree:${RUN}/integration-1ee9"]`);
		await glide(FILM.width - 520, 430, 360);
		// The window's top right corner, from where the chat's lines end.
		const right: Camera = { x: FILM.width - 785, y: -40, zoom: 1.9 };
		caption("Pipeline", "How many agents are at work, by role", right, true);
		await take(1400);
		const says: Record<string, string> = {
			stuck: "It says when a run or a worker is stuck",
			blocked: "What blocked it",
			done: "And what a finished run left behind",
		};
		for (const [name, nextStatus, nextOver, nextAgo] of later) {
			await fresh(nextStatus, nextOver, nextAgo, () => sidebar(false));
			await put(FILM.width - 520, 430);
			await pause(200);
			caption("Pipeline", says[name]!, right);
			await take(1500);
		}

		// The first chat again, and the light look.
		caption("Dark and light", "It follows your system");
		await go(address("build"), said("Want me to remove it?"));
		await sidebar(true);
		await put(800, 500);
		await pause(400);
		await take(800);
		await wear("light");
		await take(2000);
		await wear("dark");
		await end();
	});

	it("the limits, filmed from the whole window and back", async () => {
		const { take, caption, glide, put, end } = filming("limits");
		await size(FILM);
		await scheme("dark");
		await open("build", "Want me to remove it?");
		await waitFor("[data-limits-ring]");
		const rest = { x: 800, y: 500 };
		await put(rest.x, rest.y);
		await pause(500);
		// The scene as the camera sees it whole, named by the page's px at the picture's left and top.
		const all: Camera = { x: -96, y: -52.8, zoom: 1 };
		const foot: Camera = { x: -44, y: FILM.height - 397, zoom: 2.4 };
		const ring = async (provider: string) => {
			const { x, y, width, height } = (await box(`[data-limits-ring="${provider}"]`))!;
			return { x: x + width / 2 + 4, y: y + height / 2 + 5 };
		};
		caption("Limits", "How much of your Claude and Codex plans is used", all);
		await take(1300);
		const claude = await ring("anthropic");
		await glide(claude.x, claude.y, 1000, foot);
		await waitFor("[data-limits-card]");
		await pause(450);
		await take(2000);
		// From one ring to the next in one step: on the way one card fades over the other.
		const codex = await ring("openai-codex");
		await put(codex.x, codex.y);
		await page.browser.wait(
			`(() => { const cards = [...document.querySelectorAll('[data-limits-card]')]; return cards.length === 1 && cards[0].innerText.includes('Codex'); })()`,
		);
		await pause(450);
		await take(1900);
		// Back to where it began: the camera first, the card still there, then the pointer, and the card goes. The last
		// frame is the first one, so it starts again unseen.
		await glide(rest.x, rest.y, 1240, all, 0.3);
		await waitGone("[data-limits-card]");
		await end();
	});

	it("the browser beside the chat, a comment on its page", async () => {
		const pane = "[data-browser-pane]";
		const screen = `${pane} [data-browser-screen]`;
		/** The page's own picture is there, the sharp one. */
		const sharp = () =>
			page.browser.wait(
				`(() => { const image = document.querySelector(${JSON.stringify(`${screen} img`)}); return image?.complete === true && Math.abs(image.naturalWidth / image.getBoundingClientRect().width - 2) < 0.01; })()`,
			);
		const { take, caption, glide, onto, press, put, end } = filming("browser");
		await size(FILM);
		await scheme("dark");
		await page.open(address("header"));
		await waitFor("[data-coding-session]");
		// The agent opens the shop itself, which brings the panel.
		await say("header", "Make the header calmer, then show me the shop");
		await waitFor(`${pane}[data-browser-state="page"]`);
		await page.browser.wait(
			`document.querySelector('[data-coding-session]').innerText.includes('click what should change next')`,
		);
		await dress();
		await divider();
		await page.browser.drag("[data-shots-divider]", SIDEBAR + 8 + 400, 480);
		await put(640, 470);
		await sharp();

		caption("Browser", "The app you are building, beside the chat");
		await take(1500);
		// Closer: the page, its toolbar and its foot.
		const near: Camera = { x: 700, y: -20, zoom: 1.45 };
		caption("Browser", "Press Comment, and click what is wrong", near, true);
		await onto(one(`${pane} [data-browser-comment]`), 600);
		await press();
		await waitFor(`${pane} [data-browser-comment][aria-pressed=true]`);
		await pause(300);
		await take(500);
		const at = (await box(screen))!;
		// The shop's button, near the start of the page: a press on it says what the comment is on.
		await glide(at.x + 130, at.y + 304, 720);
		await press();
		await page.browser.wait(`document.activeElement?.matches('${pane} [data-browser-card] textarea') === true`);
		await pause(400);
		await take(400);
		caption("Browser", "Write what should change", near);
		for (const text of ["Too grey.", " Use the", " orange of", " the chair."]) {
			await page.browser.call("Input.insertText", { text });
			await pause(120);
			await take(240);
		}
		await pause(400);
		await take(700);
		await size(VIEW);
		await pause(600);
		await sharp();
		await shot("browser-dark");
		await size(FILM);
		await onto(one(`${pane} [data-browser-card] [data-browser-send]`), 420);
		await press();
		caption("Browser", "Pi gets your words, a picture and the element", whole, true);
		await page.browser.wait(`${one("[data-coding-session]")}.innerText.includes("has the chair's orange now")`);
		// The page follows its file, and its sharp picture comes once it holds still.
		await pause(2500);
		await sharp();
		await take(1600);
		caption("Browser", "And fixes it, while you watch", { x: 640, y: 24, zoom: 1.95 }, true);
		await take(2600);
		await end();
	});
});
