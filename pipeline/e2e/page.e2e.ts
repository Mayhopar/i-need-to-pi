// The panel on Pi Roam's own test server, in headless Chromium, the whole bundle loaded: a real checkout with made-up
// pipeline runs (a state file, git worktrees and branches), read by the plugin's server part and drawn right of the
// chat. Shown; a Work row's list unfolded below it and folded again; gone while a view shows beside the chat; tight,
// then gone, as the window narrows; read again when the window gets the focus back; the chat's own subagent listed
// while it works, its tab opened by a press; the agents alone in a folder with no pipeline; a screenshot of each
// state, and no error in the page's console.
//
// Not part of `node --test pipeline/test/`: it needs Pi Roam installed beside the bundle (`node_modules`), Pi's Node,
// git and a Chromium (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 pipeline/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from "node:fs/promises";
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
	callAnswer,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const PANEL = "[data-pipeline-panel]";
const ROW = (key: string) => `${PANEL} [data-pipeline-row="${key}"]`;
const TOGGLE = "[data-frame-panel-toggle]";

/** A window wide enough for the whole panel with the sidebar open; one that leaves it tight; one that leaves none. */
const WIDE = { width: 1728, height: 1000, phone: false } as const;
const MIDDLE = { width: 1512, height: 900, phone: false } as const;
const SMALL = { width: 1280, height: 900, phone: false } as const;

const RUN = "resume-0ac3";
const OLD = "20261224-012048-c54e";

/** The state file of the newest run, `seconds` being now. */
function running(seconds: number): object {
	const worker = (name: string) => ({
		thread_id: name,
		attempt_started_at: seconds - 600,
		last_activity: seconds - 60,
		watchdog: {},
	});
	return {
		run_id: RUN,
		status: "running",
		created_at: seconds - 1800,
		started_at: seconds - 1700,
		integration_branch: `pipeline/${RUN}`,
		settings: { limits: { lease_ttl_ticks: 2, tick_seconds: 60, permission_stall_minutes: 10 } },
		tasks: [
			{ id: "share-model", status: "accepted", attempt: 1, thread_id: null },
			{ id: "share-button", status: "building", attempt: 1, ...worker("pipeline-build-d0f6bdf7") },
			{ id: "share-sheet", status: "building", attempt: 2, ...worker("pipeline-build-5f5ad98f") },
			{ id: "goal-verification", status: "pending", attempt: 0, thread_id: null },
		],
	};
}

describe("the pipeline panel", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let folder: FolderPath;
	let pi: WorkspaceId;
	let home: WorkspaceId;
	let chat: SessionId;

	const shot = (name: string) => page.browser.screenshot(join(SHOTS, `pipeline-${name}.png`));
	const js = <T>(code: string) => page.browser.evaluate<T>(code);
	const waitFor = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const waitGone = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
	const waitText = (selector: string, text: string) =>
		page.browser.wait(
			`document.querySelector(${JSON.stringify(selector)})?.innerText.includes(${JSON.stringify(text)}) === true`,
		);
	const box = (selector: string) =>
		js<{ left: number; right: number; top: number; width: number } | null>(
			`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, width: r.width }; })()`,
		);
	/** A row's icon aside, its name and its words. */
	const said = (key: string) =>
		js<string>(
			`[...document.querySelectorAll(${JSON.stringify(`${ROW(key)} > span:not(:first-child)`)})].map((part) => part.innerText).filter(Boolean).join(' | ')`,
		);
	const git = (cwd: string, ...args: string[]) =>
		execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
		}).toString();
	const state = (run: string) => join(folder, ".pipeline/runs", run, "state.json");

	before(async () => {
		// The checkout: one commit on main, the pipeline's folder out of git's sight.
		folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "pipeline-page-"))));
		git(folder, "init", "-q", "-b", "main");
		await writeFile(join(folder, "README.md"), "# Shop\n");
		await writeFile(join(folder, ".git/info/exclude"), ".pipeline\n");
		git(folder, "add", "README.md");
		git(folder, "commit", "-q", "-m", "start");
		// An earlier run: blocked, a worktree left behind and a branch one commit ahead.
		const runs = join(folder, ".pipeline/runs");
		await mkdir(join(runs, OLD, "worktrees"), { recursive: true });
		await mkdir(join(runs, RUN, "worktrees"), { recursive: true });
		await writeFile(join(folder, ".pipeline/project.json"), JSON.stringify({ project_id: "roam" }));
		const old = join(runs, OLD, "worktrees/integration-old");
		git(folder, "worktree", "add", "-q", "-b", `pipeline/${OLD}`, old);
		await writeFile(join(old, "old.txt"), "old\n");
		git(old, "add", "old.txt");
		git(old, "commit", "-q", "-m", "an accepted task of the earlier run");
		await writeFile(state(OLD), JSON.stringify({ run_id: OLD, status: "blocked", created_at: 1, tasks: [] }));
		const before = new Date(Date.now() - 3 * 60 * 60_000);
		await utimes(state(OLD), before, before);
		await utimes(join(runs, OLD), before, before);
		// The newest run: running, its branch two commits ahead, a builder's worktree beside the integration's.
		const integration = join(runs, RUN, "worktrees/integration-1ee9");
		git(folder, "worktree", "add", "-q", "-b", `pipeline/${RUN}`, integration);
		for (const name of ["one", "two"]) {
			await writeFile(join(integration, `${name}.txt`), `${name}\n`);
			git(integration, "add", `${name}.txt`);
			git(integration, "commit", "-q", "-m", `accepted: ${name}`);
		}
		git(folder, "worktree", "add", "-q", "--detach", join(runs, RUN, "worktrees/build-share-button-1"));
		await writeFile(join(runs, RUN, "tasks.json"), "{}");
		await writeFile(state(RUN), JSON.stringify(running(Date.now() / 1000)));

		page = await openPage(
			{
				plugins: [TEST_MODEL_PROVIDER, process.env.PIPELINE_PLUGINS ?? join(import.meta.dirname, "../..")],
				as: machineOwner,
				viewport: WIDE,
				colorScheme: "dark",
			},
			context,
		);
		await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			pi = await things.pi({}, ctx);
			home = (await makeWorkspace(things, Project, { workspace: pi, name: "shop", input: { folder }, by }, ctx))
				.workspace;
			const provider = await testModelProvider(
				page.server,
				{ workspace: home, by: page.as, script: ["The run is going. I'm watching it."] },
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			chat = sessionOf(
				(
					await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: home, name: "Add a share button", input: { model }, by },
						ctx,
					)
				).workspace,
			);
		}, context);
		const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
			(await page.server.client(page.as, context)).root(fn, context);
		await asOwner(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: chat, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: chat, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session: chat, conversation: main });
			await withTicks(feed, "send")!.submit(
				{ parts: ["/pipeline Add a share button"], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			);
		});
		await page.open(`/w/${pi}/${home}/${chat}?app=pi.coding.app`);
		await page.browser.wait(
			`document.querySelector('[data-coding-session]')?.innerText.includes("The run is going.")`,
		);
	});

	after(async () => {
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("says what the run is doing, right of the chat, and leaves the chat where it is", async () => {
		await waitFor(PANEL);
		await waitText(PANEL, "Unmerged");
		assert.match(await said("run"), /^Running \| ticked \d+s ago$/);
		assert.equal(await page.browser.text(`${PANEL} section:nth-of-type(2) > div:first-child`), "Agents · 2");
		assert.equal(await said("role:build"), "Build | 2 working");
		assert.equal(await said("building:share-button"), "share-button | 10m");
		assert.equal(await said("building:share-sheet"), "share-sheet | try 2 · 10m");
		assert.equal(await said("role:review"), "Review | waiting");
		assert.equal(await said("tasks"), "Tasks | 1/4");
		assert.equal(await said("worktrees"), "Worktrees | 2 · 1 old");
		assert.equal(await said("unmerged"), "Unmerged | 2 commits · 1 older");
		// In the margin: right of the chat's column, inside its pane; the column centred in its pane as without it.
		const panel = (await box(PANEL))!;
		const column = (await box("[data-main-foot]"))!;
		const pane = (await box('[data-pane-body][data-pane="transcript"]'))!;
		assert.ok(panel.left >= column.right && panel.right <= pane.right, JSON.stringify({ panel, column, pane }));
		assert.equal(panel.width, 260);
		assert.ok(Math.abs(column.left - pane.left - (pane.right - column.right)) <= 1, JSON.stringify({ column, pane }));
		assert.equal(
			await js<boolean>(`document.querySelector(${JSON.stringify(PANEL)}).hasAttribute('data-tight')`),
			false,
		);
		await shot("running-dark");
		await page.browser.colorScheme("light");
		await new Promise((done) => setTimeout(done, 400));
		await shot("running-light");
		await page.browser.colorScheme("dark");
	});

	it("unfolds a Work row's list below it, indented, and folds it again", async () => {
		/** The rows under row `key`: each one's name and words, a run's name marked. */
		const under = (key: string) =>
			js<string[]>(
				`[...(document.querySelector(${JSON.stringify(ROW(key))})?.nextElementSibling?.querySelectorAll('[data-pipeline-row]') ?? [])].map((row) => (row.hasAttribute('data-heading') ? '# ' : '') + [...row.querySelectorAll(':scope > span')].map((part) => part.innerText).filter(Boolean).join(' | '))`,
			);
		const expanded = (key: string) =>
			js<string | null>(`document.querySelector(${JSON.stringify(ROW(key))}).getAttribute('aria-expanded')`);
		assert.equal(await expanded("worktrees"), "false");
		assert.deepEqual(await under("worktrees"), []);
		await page.browser.click(ROW("worktrees"));
		await page.browser.wait(
			`document.querySelector(${JSON.stringify(ROW("worktrees"))}).getAttribute('aria-expanded') === 'true'`,
		);
		const listed = await under("worktrees");
		assert.equal(listed.length, 5);
		assert.equal(listed[0], `# ${RUN} | newest`);
		assert.match(listed[1]!, /^build-share-button-1 \| [0-9a-f]{7}$/);
		assert.match(listed[2]!, /^integration-1ee9 \| [0-9a-f]{7}$/);
		assert.equal(listed[3], `# ${OLD}`);
		assert.match(listed[4]!, /^integration-old \| [0-9a-f]{7}$/);
		// Below its row, and indented: a worktree starts right of where "Worktrees" does; the rows after it moved down.
		const row = (await box(ROW("worktrees")))!;
		const tree = (await box(ROW(`tree:${RUN}/build-share-button-1`)))!;
		const next = (await box(ROW("unmerged")))!;
		assert.ok(
			tree.top > row.top && tree.left >= row.left + 16 && next.top > tree.top,
			JSON.stringify({ row, tree, next }),
		);
		await shot("worktrees-unfolded");
		// The other rows fold their own lists the same way.
		await page.browser.click(ROW("tasks"));
		await page.browser.click(ROW("unmerged"));
		assert.deepEqual(await under("tasks"), [
			"share-model | accepted",
			"share-button | building",
			"share-sheet | building",
			"goal-verification | pending",
		]);
		assert.deepEqual(await under("unmerged"), [`${RUN} | 2 commits`, `${OLD} | 1 commit`]);
		await shot("all-unfolded");
		// The panel stays in the margin, and the chat where it was.
		const panel = (await box(PANEL))!;
		const column = (await box("[data-main-foot]"))!;
		assert.ok(panel.left >= column.right && panel.width === 260, JSON.stringify({ panel, column }));
		for (const key of ["tasks", "worktrees", "unmerged"]) await page.browser.click(ROW(key));
		assert.equal(await expanded("worktrees"), "false");
		assert.deepEqual([await under("tasks"), await under("worktrees"), await under("unmerged")], [[], [], []]);
	});

	it("is gone while a view shows beside the chat, and back when the views are hidden", async () => {
		await waitFor(TOGGLE);
		await page.browser.click(ROW("worktrees"));
		// Nothing beside the chat: the toggle opens the Apps list there.
		await page.browser.click(TOGGLE);
		await waitGone(PANEL);
		await shot("beside");
		// Views open: the toggle hides them, and the panel has its margin again, its list unfolded as it was left.
		await page.browser.click(TOGGLE);
		await waitFor(PANEL);
		await waitFor(ROW(`tree:${RUN}/build-share-button-1`));
		await page.browser.click(ROW("worktrees"));
		await page.browser.click(TOGGLE);
		await waitGone(PANEL);
		await page.browser.click(TOGGLE);
		await waitFor(PANEL);
	});

	it("takes its tight form in a narrower window, and is gone where the margin is too small", async () => {
		await page.browser.size(MIDDLE);
		await page.browser.wait(`document.querySelector(${JSON.stringify(PANEL)})?.hasAttribute('data-tight') === true`);
		const panel = (await box(PANEL))!;
		assert.ok(panel.width >= 150 && panel.width < 200, JSON.stringify(panel));
		assert.match(await said("run"), /^Running \| \d+s ago$/);
		assert.equal(await said("building:share-sheet"), "share-sheet | 10m");
		assert.equal(await said("unmerged"), "Unmerged | 2");
		// Nothing of a tight row is cut but a worker's name, at its start.
		assert.equal(
			await js<boolean>(
				`[...document.querySelectorAll(${JSON.stringify(`${PANEL} [data-pipeline-row] > span:last-child`)})].every((words) => words.scrollWidth <= words.clientWidth)`,
			),
			true,
		);
		await shot("tight");
		await page.browser.size(SMALL);
		await waitGone(PANEL);
		await shot("small");
		await page.browser.size(WIDE);
		await waitFor(PANEL);
	});

	it("reads again when the window gets the focus back, and says how the run ended", async () => {
		const tasks = [
			{ id: "share-model", status: "accepted", attempt: 1 },
			{ id: "share-button", status: "blocked", attempt: 3, reason: "review rejected: the button has no label" },
			{ id: "share-sheet", status: "blocked", attempt: 0, reason: "dependency_blocked" },
			{ id: "goal-verification", status: "blocked", attempt: 0, reason: "dependency_blocked" },
		];
		await writeFile(state(RUN), JSON.stringify({ ...running(Date.now() / 1000), status: "blocked", tasks }));
		// A read on the focus rests five seconds after the one before it.
		await new Promise((done) => setTimeout(done, 5_200));
		await js("window.dispatchEvent(new Event('focus'))");
		await waitText(ROW("run"), "Blocked");
		assert.match(await said("run"), /^Blocked \| \d+s ago$/);
		assert.equal(
			await page.browser.text(`${PANEL} [data-pipeline-note]`),
			"share-button: review rejected: the button has no label",
		);
		assert.equal(await said("none"), "None running");
		assert.equal(await said("worktrees"), "Worktrees | 3 left over");
		assert.equal(await said("unmerged"), "Unmerged | 2 commits · 1 older");
		await shot("blocked");
	});

	/**
	 * A session in a new project on `at` whose agent starts a subagent, `helper`, and then both keep busy for a while
	 * (a conversation takes the script's answers from its start, so the subagent runs the same steps: its own spawn is
	 * refused, the name being taken). Sent its first message; answers where its page is.
	 */
	const helped = async (name: string, at: FolderPath): Promise<string> => {
		const code =
			'try { await tools.pi__subagents__tools__spawn({ name: "helper", task: "Wait a little." }); } catch {} return "asked";';
		let project: WorkspaceId;
		let session: SessionId;
		await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			project = (await makeWorkspace(things, Project, { workspace: pi, name, input: { folder: at }, by }, ctx))
				.workspace;
			const provider = await testModelProvider(
				page.server,
				{
					workspace: project,
					by: page.as,
					script: [callAnswer("codemode", { code }), callAnswer("bash", { command: "sleep 12" }), "Helped."],
				},
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			session = sessionOf(
				(
					await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: project, name: "Get help", input: { model }, by },
						ctx,
					)
				).workspace,
			);
		}, context);
		await (await page.server.client(page.as, context)).root(async (ctx: Ctx<PiRoamPrincipal>) => {
			const things = await ctx.get(ThingsList, { workspace: session!, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session!, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
			const feed = await ctx.get(AgentConversation, { session: session!, conversation: main });
			await withTicks(feed, "send")!.submit({ parts: ["Get help."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		}, context);
		return `/w/${pi}/${project!}/${session!}?app=pi.coding.app`;
	};
	const label = () => page.browser.text(`${PANEL} section:has([data-pipeline-row^="role:"]) > div:first-child`);

	it("lists the chat's own subagent while it works, and opens its tab at a press", async () => {
		await page.open(await helped("shop again", folder));
		await waitFor(ROW("agent:helper"));
		// The run is blocked by now: nobody of it works, the chat's subagent does.
		assert.match(await said("run"), /^Blocked/);
		assert.equal(await label(), "Agents · 1");
		assert.equal(await said("role:subagents"), "Subagents | 1 working");
		assert.equal(await said("agent:helper"), "helper");
		assert.equal(await js<boolean>(`document.querySelector(${JSON.stringify(ROW("none"))}) === null`), true);
		await shot("subagent");
		// A press opens its tab beside the chat, and the panel gives way to it.
		await page.browser.click(ROW("agent:helper"));
		await waitGone(PANEL);
		await page.browser.wait(
			`document.querySelectorAll('[data-coding-session] [data-pane-body][data-pane]').length > 1`,
		);
	});

	it("shows the agents alone in a folder with no pipeline, for as long as one is at work", async () => {
		const plain = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "pipeline-plain-"))));
		try {
			await page.open(await helped("notes", plain));
			await waitFor(ROW("agent:helper"));
			assert.equal(await js<number>(`document.querySelectorAll(${JSON.stringify(`${PANEL} section`)}).length`), 1);
			assert.equal(await label(), "Agents · 1");
			assert.equal(await said("role:subagents"), "Subagents | 1 working");
			assert.equal(await js<boolean>(`document.querySelector(${JSON.stringify(ROW("run"))}) === null`), true);
			await shot("agents-alone");
			// The subagent ends: nothing is left to say.
			await waitGone(PANEL);
		} finally {
			await rm(plain, { recursive: true, force: true });
		}
	});

	it("leaves no error in the page", async () => {
		await page.browser.leave();
		assert.deepEqual(page.browser.errors, []);
	});
});
