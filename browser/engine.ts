// The browser itself: one Chromium for each project, tabs for each conversation, who is in control, and the pictures of the
// page for the panel.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { diagnostics, elementPlaces, pageAction } from "./browser-page.ts";
import type { BrowserContext, BrowserType, CDPSession, Page, ScreencastFrame } from "./playwright.ts";
import type { BrowserState, Command, Point, Reply, Scope, Viewport } from "./protocol.ts";

// Before a pane connects, agent-only tabs still need a deterministic viewport.
const viewport = { width: 1280, height: 800 };
const idleTimeout = 30 * 60 * 1000;
/** How long a page shows nothing new before its picture is taken again, sharp. */
const quietFor = 300;
/** How often a sharp picture is tried of what is shown. A page that gives none is not asked for ever. */
const stillTries = 3;
/**
 * How long something waits for a page. Chromium holds back what is asked of a page while another address loads in it: that
 * may take as long as the server there likes, and nobody else is to wait for it.
 */
const patience = 300;
/** The commands that bring another page. */
const loads: readonly Command["action"][] = ["new", "navigate", "back", "forward", "reload"];
/** No sharp picture of a page wider or higher than this: it would be too large to send. */
const stillMost = 2048;
let revision = 0;

/** Waits for it, but not longer than for a page that answers. It goes on by itself then. */
const briefly = (under: Promise<unknown>) => Promise.race([under, sleep(patience, undefined, { ref: false })]);

const isFailure = (url: string) => url.startsWith("chrome-error:");

class Tab {
	readonly id = randomUUID();
	readonly page: Page;
	readonly logs: ReturnType<typeof diagnostics>;
	session?: Promise<CDPSession>;
	timer?: NodeJS.Timeout;
	frame?: string;
	revision = 0;
	fitPane = true;
	scroll?: Point;
	/** Somebody asked to close it, so its going is no sign of a crash. */
	asked = false;
	/** The screencast's last picture: the same one again is no news. `frame` may be the sharp one of it. */
	private shown?: string;
	/** Sharp pictures by the screencast's, the last two: a blinking caret goes back and forth between them. */
	private known: { shown: string; still: string }[] = [];
	/** The last still, until the screencast shows that the page was the same after it. */
	private unproven?: { shown: string; still: string };
	private quiet?: NodeJS.Timeout;
	private still?: Promise<void>;
	/** The sharp pictures tried of what is shown. */
	private tries = 0;
	private held = 0;
	/** The address of what is in front. It changes only as a document takes its place there, not when one is asked for. */
	private address: string;
	/** Told as a document takes its place in front. */
	private placed = Promise.withResolvers<void>();
	private named = "";
	/** The load under way that somebody asked for. */
	private loading?: { ending: AbortController; done: Promise<unknown> };

	constructor(page: Page, paused: () => boolean) {
		this.page = page;
		this.address = page.url();
		// A popup whose address did not open: its request was over before anybody could listen.
		if (isFailure(this.address)) void this.askAddress();
		// Chromium's own page for an address that did not open comes right after that request failed. One that was aborted
		// (a file, a newer address, given up) brings no page.
		let failed: string | undefined;
		page.on("requestfailed", (request) => {
			if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
			if (request.failure()?.errorText !== "net::ERR_ABORTED") failed = request.url();
		});
		page.on("framenavigated", (frame) => {
			if (frame !== page.mainFrame()) return;
			this.address = frame.url();
			this.placed.resolve();
			this.placed = Promise.withResolvers();
			if (isFailure(this.address)) {
				if (failed === undefined) void this.askAddress();
				else this.address = failed;
			}
			failed = undefined;
		});
		this.logs = diagnostics(page, paused);
	}

	/** The address of what is in front: for Chromium's own page for a failure, the one that did not open. */
	url() {
		return this.address;
	}

	private async askAddress() {
		try {
			const session = await this.page.context().newCDPSession(this.page);
			const { frameTree } = await session.send("Page.getFrameTree");
			await session.detach();
			if (isFailure(this.address)) this.address = frameTree.frame.unreachableUrl ?? this.address;
		} catch {
			// The page closed meanwhile.
		}
	}

	/** Whether somebody's address is on its way, the page before it still in front. */
	get busy() {
		return this.loading !== undefined;
	}

	/** Loads a page in place of what still loads: the newest one counts. `signal`: an agent's, ended by a takeover. */
	async load(run: (signal: AbortSignal) => Promise<Reply>, signal?: AbortSignal): Promise<Reply> {
		const before = this.loading;
		const ending = new AbortController();
		const either = signal ? AbortSignal.any([ending.signal, signal]) : ending.signal;
		const done = (async () => {
			if (before) {
				before.ending.abort(new Error("Another page was opened in this tab meanwhile"));
				await before.done;
			}
			either.throwIfAborted();
			const placed = this.placed.promise;
			try {
				return await run(either);
			} catch (error) {
				// Chromium would go on with it, and hold back whatever is asked of the page until then.
				if (either.aborted || /Timeout \d+ms exceeded/.test(String(error))) await this.stopLoading();
				// The failure is told before Chromium's page for it comes, which would end what is opened until then.
				else if (/net::ERR_(?!ABORTED)/.test(String(error))) await briefly(placed);
				throw error;
			}
		})();
		const mine = { ending, done: done.catch(() => {}) };
		this.loading = mine;
		try {
			return await done;
		} catch (error) {
			// The person went elsewhere: by another address, a link on the page, or closing the tab. That is no failure.
			const left = ending.signal.aborted || this.asked || /ERR_ABORTED|interrupted by another/.test(String(error));
			if (!signal && left) return { result: this.url() };
			throw error;
		} finally {
			if (this.loading === mine) this.loading = undefined;
		}
	}

	private async stopLoading() {
		try {
			const session = await this.page.context().newCDPSession(this.page);
			await session.send("Page.stopLoading");
			await session.detach();
		} catch {
			// The page closed meanwhile.
		}
	}

	async resize({ width, height }: Viewport, signal?: AbortSignal) {
		if (![width, height].every((size) => Number.isInteger(size) && size >= 100 && size <= 4096))
			throw new Error("Viewport dimensions must be integers between 100 and 4096");
		const current = this.page.viewportSize();
		if (current?.width === width && current.height === height) return;
		await this.hold(async () => {
			await this.page.setViewportSize({ width, height });
			const session = await this.session;
			await session?.send("Emulation.setVisibleSize", { width, height });
		}, signal);
	}

	// Only encode frames for panes that are actively watching. CDP can keep
	// pushing a full stream even for a hidden, animated tab.
	async watch() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.stop(), 3000).unref();
		if (!this.session) {
			const session = this.start();
			this.session = session;
			// Right as one page takes the place of another there is none to watch. The next question tries again.
			session.catch(() => {
				if (this.session === session) this.session = undefined;
			});
		}
		await briefly(this.session.catch(() => {}));
	}

	/** The page's title, or the one it had: asked right as an address begins to load, Chromium answers after that. */
	async title() {
		const asked = this.page.title().then((title) => {
			this.named = title;
		});
		await briefly(asked.catch(() => {}));
		return this.named;
	}

	private async start() {
		const session = await this.page.context().newCDPSession(this.page);
		// Chromium can clamp the backing window to 500 px while the page itself
		// reports 390 px. Match the screencast surface to the input coordinate space.
		await session.send("Emulation.setVisibleSize", this.page.viewportSize() ?? viewport);
		session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
			void session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
			const size = this.page.viewportSize();
			// The native window can finish resizing after setVisibleSize and restore
			// Chromium's minimum width. Correct the surface before showing that frame.
			if (size && (metadata.deviceWidth !== size.width || metadata.deviceHeight !== size.height)) {
				// While a still is taken the surface has its size, and goes back by itself.
				if (!this.still) void session.send("Emulation.setVisibleSize", size).catch(() => {});
				return;
			}
			this.show(data, metadata);
		});
		await session.send("Page.startScreencast", { format: "jpeg", quality: 80 });
		return session;
	}

	private show(data: string, { scrollOffsetX: x, scrollOffsetY: y }: ScreencastFrame["metadata"]) {
		const proven = this.unproven;
		this.unproven = undefined;
		if (proven?.shown === data) this.known = [proven, ...this.known].slice(0, 2);
		// A still makes the screencast send its picture once more. Were that news, stills would never end.
		if (data === this.shown && x === this.scroll?.x && y === this.scroll.y) return;
		const still = this.known.find((known) => known.shown === data)?.still;
		this.shown = data;
		this.frame = still ?? data;
		this.scroll = { x, y };
		this.revision = ++revision;
		this.tries = 0;
		clearTimeout(this.quiet);
		if (!still) this.sharpenSoon();
	}

	private sharpenSoon() {
		clearTimeout(this.quiet);
		this.quiet = setTimeout(() => {
			if (this.held || this.still || !this.session || !this.shown || this.frame !== this.shown) return;
			if (this.tries === stillTries) return;
			this.tries++;
			this.still = this.sharpen(this.session)
				.catch(() => {})
				.finally(() => {
					this.still = undefined;
					// It failed, or something changed meanwhile, whose own turn passed: what is shown is soft still.
					if (this.session && this.frame === this.shown) this.sharpenSoon();
				});
		}, quietFor).unref();
	}

	/**
	 * The screencast has one pixel per CSS pixel, which looks soft on most screens. Takes one picture with two of a page
	 * that holds still, unless the page, its size or its scroll changed meanwhile.
	 */
	private async sharpen(watching: Promise<CDPSession>) {
		const { shown, revision: before } = this;
		const size = this.page.viewportSize();
		const url = this.page.url();
		if (!shown || !size || Math.max(size.width, size.height) > stillMost) return;
		const session = await watching;
		const scroll = async () => {
			const { cssVisualViewport } = await session.send("Page.getLayoutMetrics");
			return { x: cssVisualViewport.pageX, y: cssVisualViewport.pageY };
		};
		const from = await scroll();
		const { data } = await session.send("Page.captureScreenshot", {
			format: "jpeg",
			quality: 80,
			clip: { ...from, ...size, scale: 2 },
		});
		const to = await scroll();
		const now = this.page.viewportSize();
		if (this.session !== watching || this.revision !== before || this.page.url() !== url) return;
		if (now?.width !== size.width || now.height !== size.height || to.x !== from.x || to.y !== from.y) return;
		this.unproven = { shown, still: data };
		this.frame = data;
		this.revision = ++revision;
	}

	/**
	 * Runs what changes the page's surface itself, as a screenshot does: with a still at once, the page would see a resize.
	 * Not if the owner took over during the wait for the still.
	 */
	async hold<Result>(run: () => Promise<Result>, signal?: AbortSignal): Promise<Result> {
		this.held++;
		try {
			// A page whose script never ends answers no still either.
			if (this.still) await Promise.race([this.still, sleep(1000, undefined, { ref: false })]);
			signal?.throwIfAborted();
			return await run();
		} finally {
			this.held--;
			if (this.session) this.sharpenSoon();
		}
	}

	stop() {
		clearTimeout(this.timer);
		clearTimeout(this.quiet);
		void this.session?.then((session) => session.detach()).catch(() => {});
		this.session = undefined;
		this.frame = undefined;
		this.shown = undefined;
		this.known = [];
		this.unproven = undefined;
		this.scroll = undefined;
		this.revision = 0;
	}
}

type Group = {
	conversation: string;
	tabs: Tab[];
	active?: Tab;
	opening?: Promise<void>;
	agents: number;
	/** Whether it has tabs, also while a crash takes them away one after another. */
	open: boolean;
};

// A persistent Chromium profile can only be opened once. Conversations have
// independent tab groups, but share authentication and the human takeover gate.
class Project {
	private groups = new Map<string, Group>();
	/**
	 * Each conversation's last http(s) address in front, also after its tabs were closed. A tab that only came to the front
	 * as others crashed doesn't change it.
	 */
	private addresses = new Map<string, string>();
	/** The conversations whose tabs a crash or the idle time closed. Told to nobody but the owner. */
	private ended = new Map<string, NonNullable<BrowserState["ended"]>>();
	private context?: Promise<BrowserContext>;
	private blank?: Page;
	private timer?: NodeJS.Timeout;
	private closing?: Promise<void>;
	private expired = false;
	/** Chromium is starting, which can take longer than the idle time: that is no idling. */
	private launching = false;
	private access = new AbortController();
	private launch: () => Promise<BrowserContext>;
	private idleMs: number;

	constructor(launch: () => Promise<BrowserContext>, idleMs: number) {
		this.launch = launch;
		this.idleMs = idleMs;
	}

	private touch() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			if (this.launching) return this.touch();
			for (const group of this.groups.values()) {
				if (group.tabs.length === 0) continue;
				this.remember(group);
				this.end(group, "idle");
			}
			void this.close();
		}, this.idleMs).unref();
	}

	async close() {
		if (this.closing) return this.closing;
		clearTimeout(this.timer);
		this.expired = true;
		this.blank = undefined;
		this.groups.clear();
		const context = this.context;
		this.context = undefined;
		if (context) {
			this.closing = context.then((value) => value.close());
			try {
				await this.closing;
			} finally {
				this.closing = undefined;
			}
		}
	}

	private end({ conversation }: Group, why: "crash" | "idle") {
		const url = this.addresses.get(conversation);
		this.ended.set(conversation, url === undefined ? { why } : { why, url });
	}

	private remember(group: Group) {
		// While all is closed, the tabs go one after another: none of them comes to the front.
		if (this.groups.get(group.conversation) !== group) return;
		const url = group.active?.url();
		if (url && /^https?:/.test(url)) this.addresses.set(group.conversation, url);
	}

	/**
	 * Remembers the tab that came to the front as another went by itself. Not at once: a crash can take both, one right
	 * after the other, and then the first was the one in front. A page that still answers was not part of a crash.
	 */
	private async rememberNext(group: Group) {
		const next = group.active;
		if (!next) return;
		// A page whose script is busy doesn't answer, but a crash would have taken it by then.
		const late = () => sleep(1000, undefined, { ref: false });
		await Promise.race([next.page.title().catch(late), late()]);
		if (group.active === next) this.remember(group);
	}

	private track(group: Group, page: Page) {
		const tab = new Tab(page, () => this.access.signal.aborted);
		group.tabs.push(tab);
		group.active = tab;
		group.open = true;
		this.remember(group);
		const drop = () => {
			tab.stop();
			group.tabs = group.tabs.filter((other) => other !== tab);
			if (group.active !== tab) return;
			group.active = group.tabs.at(-1);
			if (tab.asked) this.remember(group);
			else void this.rememberNext(group);
		};
		page.on("popup", (popup) => this.track(group, popup));
		page.on("framenavigated", () => {
			if (group.active === tab) this.remember(group);
		});
		page.on("close", drop);
		page.on("crash", () => {
			if (group.active === tab) this.end(group, "crash");
			drop();
			void page.close().catch(() => {});
		});
	}

	private launchContext() {
		this.launching = true;
		const launching = this.launch()
			.finally(() => {
				this.launching = false;
				if (!this.expired) this.touch();
			})
			.then((context) => {
				context.setDefaultTimeout(10_000);
				context.setDefaultNavigationTimeout(30_000);
				this.blank = context.pages()[0];
				context.once("close", () => {
					if (this.context !== launching) return;
					this.context = undefined;
					this.blank = undefined;
					// Nobody asked for it: Chromium crashed. Its pages are closed by now.
					for (const group of this.groups.values()) {
						if (group.open) this.end(group, "crash");
						group.open = false;
					}
				});
				return context;
			})
			.catch((error) => {
				if (this.context === launching) this.context = undefined;
				throw error;
			});
		return launching;
	}

	private async create(group: Group) {
		this.context ??= this.launchContext();
		const context = await this.context;
		const blank = this.blank;
		this.blank = undefined;
		this.track(group, blank ?? (await context.newPage()));
	}

	private async state(group: Group, since?: number, watch = false): Promise<BrowserState> {
		const active = group.active;
		const tabs = await Promise.all(
			group.tabs.map(async (tab) => ({
				id: tab.id,
				title: await tab.title(),
				url: tab.url(),
			})),
		);
		return {
			tabs,
			active: active?.id ?? "",
			fitPane: active?.fitPane ?? true,
			viewport: active?.page.viewportSize() ?? viewport,
			control: this.access.signal.aborted ? "human" : group.agents ? "agent" : "idle",
			revision: active?.revision ?? 0,
			scroll: active?.scroll,
			frame: watch && active?.revision !== since ? active?.frame : undefined,
		};
	}

	/** What the owner's panel gets. Only here is said that the browser ended, and where it was. */
	private async ownState(
		group: Group,
		since?: number,
		watch = false,
		places?: BrowserState["places"],
	): Promise<Reply> {
		// Before the wait: tabs that were still there don't go with an end that came after them.
		const ended = this.ended.get(group.conversation);
		const loading = group.active?.busy || undefined;
		return { state: { ...(await this.state(group, since, watch)), ended, loading, places } };
	}

	async run(scope: Scope, command: Command): Promise<Reply> {
		const { agent, conversation } = scope;
		const { action } = command;
		if (agent && ["state", "takeover", "resume", "install", "fit"].includes(action))
			throw new Error("This action is reserved for the browser owner");
		if (this.closing) await this.closing;
		const signal = agent ? this.access.signal : undefined;
		signal?.throwIfAborted();
		const poll = !agent && (action === "state" || action === "diagnostics");
		if (!poll) this.touch();
		if (action === "resume") {
			if (this.access.signal.aborted) {
				const tabs = [...this.groups.values()].flatMap((group) => group.tabs);
				// A page that is busy, or where an address still loads, does this before anything an agent asks of it later.
				await briefly(
					Promise.all(
						tabs.map((tab) => tab.page.evaluate(() => performance.clearResourceTimings()).catch(() => {})),
					),
				);
				for (const group of this.groups.values()) {
					for (const tab of group.tabs) {
						tab.stop();
						tab.logs.clearPrivate();
					}
				}
				this.access = new AbortController();
			}
			return {};
		}
		if (!agent && !poll && action !== "tabs")
			this.access.abort(new Error("Browser under human control. Wait for the owner to resume."));
		if (action === "takeover") return {};
		const group: Group = this.groups.get(conversation) ?? { conversation, tabs: [], agents: 0, open: false };
		if (this.expired && poll) return action === "state" ? this.ownState(group) : { result: [] };
		this.expired = false;
		if (agent) group.agents++;
		try {
			const first = !this.groups.has(conversation);
			if (first) {
				this.touch();
				this.groups.set(conversation, group);
				group.opening = this.create(group).catch((error) => {
					this.groups.delete(conversation);
					throw error;
				});
			}
			await group.opening;
			signal?.throwIfAborted();
			if (!first && (action === "new" || (action === "navigate" && !group.active))) await this.create(group);
			signal?.throwIfAborted();
			if (action === "new" || action === "navigate") this.ended.delete(conversation);
			return await this.act(group, command, scope.folder, signal);
		} finally {
			if (agent) group.agents--;
			// Never deliver an answer (including an error containing page content)
			// from an operation that was still in flight when the user took over.
			signal?.throwIfAborted();
		}
	}

	private async act(group: Group, command: Command, folder: string, signal?: AbortSignal): Promise<Reply> {
		if (command.action === "state") {
			const tab = group.active;
			let places: BrowserState["places"];
			try {
				if (tab?.fitPane && command.pane) {
					const resized = tab.resize(command.pane);
					resized.catch(() => {});
					await briefly(resized);
				}
				await tab?.watch();
				if (tab && command.pins?.length) {
					const asked = elementPlaces(tab.page, command.pins).then((now) => {
						places = now;
					});
					// A page that loads or never rests doesn't answer: the pins go by its scroll then.
					await briefly(asked.catch(() => {}));
				}
			} catch (error) {
				// It crashed or closed meanwhile. The answer says so.
				if (group.active === tab) throw error;
			}
			return this.ownState(group, command.since, true, places);
		}
		if (command.action === "tabs") return { result: await this.state(group) };
		if (command.action === "switch" || command.action === "close") {
			const tab = group.tabs.find((tab) => tab.id === command.tab);
			if (!tab) throw new Error("Tab not found in this conversation");
			if (command.action === "close") {
				tab.asked = true;
				await tab.page.close();
				group.open = group.tabs.length > 0;
			} else {
				group.active = tab;
				this.remember(group);
				this.ended.delete(group.conversation);
			}
			return { result: await this.state(group) };
		}
		const tab = group.active;
		if (!tab) throw new Error("Open a new browser tab first");
		if (command.action === "diagnostics") return { result: tab.logs.read(command.panel), tab: tab.id };
		if (command.action === "fit") {
			tab.fitPane = true;
			return {};
		}
		if (command.action === "resize") {
			await tab.resize(command, signal);
			// Taken over halfway: the size still follows the owner's panel, which sets it again.
			signal?.throwIfAborted();
			tab.fitPane = false;
			return { result: tab.page.viewportSize() };
		}
		if (loads.includes(command.action)) return tab.load((ending) => pageAction(tab, command, folder, ending), signal);
		const act = () => pageAction(tab, command, folder, signal);
		return command.action === "screenshot" || command.action === "annotate" ? tab.hold(act, signal) : act();
	}
}

export class BrowserEngine {
	private projects = new Map<string, Project>();
	private root: string;
	private chromium: () => BrowserType | undefined;
	private idleMs: number;
	/** `chromium` is asked at each launch: it may be installed long after this is made. */
	constructor(root: string, chromium: () => BrowserType | undefined, idleMs = idleTimeout) {
		this.root = root;
		this.chromium = chromium;
		this.idleMs = idleMs;
	}
	async run(scope: Scope, command: Command): Promise<Reply> {
		let project = this.projects.get(scope.project);
		if (!project) {
			const profile = join(this.root, createHash("sha256").update(scope.project).digest("hex"));
			project = new Project(async () => {
				const chromium = this.chromium();
				if (!chromium) throw new Error("Chromium is not installed");
				return chromium.launchPersistentContext(profile, {
					channel: "chromium",
					chromiumSandbox: true,
					viewport,
					headless: true,
				});
			}, this.idleMs);
			this.projects.set(scope.project, project);
		}
		return project.run(scope, command);
	}
	async close() {
		await Promise.all([...this.projects.values()].map((project) => project.close()));
		this.projects.clear();
	}
}
