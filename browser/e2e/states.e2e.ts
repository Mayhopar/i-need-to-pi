// Every state of the panel, reached the way it happens and pictured: an empty data folder, a download held back and one that
// breaks off (a server on this computer stands in for Playwright's), Chromium killed, a chat that is shared. Pig's and
// Tasks' panels are pictured in the same window, to compare. Then the panel on a phone, and without the bundle's look.
//
// What it needs is in `page.e2e.ts`; `BROWSER_LOOKS=dark` pictures one look. The pictures go to `PI_ROAM_SHOTS`.
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=280000 browser/e2e/states.e2e.ts

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	ids,
	openPage,
	owner,
	PHONE,
	person,
	ROOT_CONVERSATION,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { Browser } from "../own.ts";
import type { Command, Reply } from "../protocol.ts";
import { environment, givePlaywright, localServer, serverErrors, still, testChromium, undoing } from "../test/kit.ts";

const PANE = "[data-browser-pane]";
const SCREEN = `${PANE} [data-browser-screen]`;
const ADDRESS = `${PANE} [data-browser-address]`;
const CARD = `${PANE} [data-browser-card]`;
const LOOKS = (["dark", "light"] as const).filter((look) => (process.env.BROWSER_LOOKS ?? look).includes(look));

/** The panel at its smallest beside the chat is about 316 px wide. */
const WIDTHS = {
	wide: { width: 1600, height: 960, phone: false },
	narrow: { width: 1100, height: 800, phone: false },
} as const;
type Width = keyof typeof WIDTHS;

const html = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${title}</title><style>
body { margin: 0; font: 16px/1.5 system-ui; background: #f7f3ea; color: #2b2520; }
nav { display: flex; justify-content: space-between; padding: 20px 28px; font-weight: 600; }
main { padding: 28px; } h1 { margin: 0 0 12px; font-size: 40px; line-height: 1.1; color: #6b3517; }
#buy { margin: 12px 0 28px; padding: 12px 20px; border: 0; border-radius: 24px; background: #6b3517; color: #fff; font: inherit; }
.chairs { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 16px; }
.chairs div { height: 150px; border-radius: 16px; background: #dcb98e; } .chairs div:nth-child(even) { background: #a8b59a; }
</style></head><body><nav><span>Holm</span><span>Bag</span></nav><main>${body}</main></body></html>`;
const PAGES: Record<string, string> = {
	"/": html(
		"Holm chairs",
		`<h1 id="hero">Good chairs, made to last</h1><p>Oak and ash, from a small workshop.</p><button id="buy">See the chairs</button>
		<div class="chairs"><div></div><div></div><div></div><div></div></div>
		<script>console.log("4 chairs in the shop"); console.warn("The picture of the oak chair is large")</script>`,
	),
	"/bag": html("Your bag", `<h1>Your bag</h1><p>Nothing in it yet.</p>`),
};
const DESIGN = `<div title="Board" style="position:relative;width:320px;height:240px;background-color:white">
<span title="Words" style="position:absolute;left:40px;top:40px;font-size:20px">Good chairs</span></div>`;

async function listening(server: Server): Promise<string> {
	await new Promise<void>((done) => server.listen(0, "localhost", done));
	const address = server.address();
	assert(address && typeof address !== "string");
	return `localhost:${address.port}`;
}

describe("Browser's states", { skip: BROWSER_SKIP, concurrency: true }, () => {
	let site: Server;
	let url: string;
	/** Until then Playwright's folder of browsers is the first case's empty one, which counts for the whole process. */
	let chromiumThere = Promise.resolve();

	before(async () => {
		// Read from the real folder of Playwright's browsers, and fetched if need be, before a case names another one.
		await testChromium();
		site = createServer((request, response) => {
			const text = PAGES[request.url ?? "/"];
			response.writeHead(text ? 200 : 404, { "content-type": "text/html" });
			response.end(text);
		});
		url = await listening(site);
	});
	after(() => {
		site?.closeAllConnections();
		site?.close();
	});

	/** A page signed in as the owner, with a chat in a project of its own, on a server with these plugins of the bundle. */
	async function start(
		undo: ReturnType<typeof undoing>,
		plugins: readonly string[],
		viewport: typeof PHONE = WIDTHS.wide,
	) {
		const folder = await realpath(await mkdtemp(join(tmpdir(), "browser-states-")));
		undo(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
		await mkdir(join(folder, "designs"));
		await writeFile(join(folder, "designs", "chairs.html"), DESIGN);
		const page = await openPage(
			{
				...localServer,
				plugins: [...plugins.map((name) => join(import.meta.dirname, "../..", name)), TEST_MODEL_PROVIDER],
				as: owner,
				viewport,
				colorScheme: LOOKS[0] ?? "dark",
				ownServer: "Chromium and its tabs belong to the server's memory",
			},
			context,
		);
		undo(() => page.close(context));
		const { browser, server } = page;
		const made = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await things.pi({}, ctx);
			const input = { folder: ids.folder(folder) };
			const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Holm", input, by }, ctx);
			const provider = await testModelProvider(server, { workspace, by: page.as, script: ["Here."] }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const chat = { workspace, name: "Shop front", input: { model }, by };
			const session = (await makeWorkspace(things, SessionWorkspace, chat, ctx)).workspace;
			return { session: sessionOf(session), path: `/w/${pi}/${workspace}/${session}` };
		}, context);
		const session: SessionId = made.session;
		/** The plugin's data folder on this server. */
		const data = join(server.dataDir, "forktheseguys.browser");

		async function run(who: "agent" | "owner", command: Command): Promise<Reply> {
			const client = await server.client(who === "agent" ? { kind: "worker", session } : page.as, context);
			return client.root(async (ctx) => {
				const remote = await ctx.get(Browser, { session });
				return JSON.parse(await remote.run({ conversation: ROOT_CONVERSATION, command }, ctx));
			}, context);
		}
		const shown = (state: string) =>
			browser.wait(`document.querySelector('${PANE}')?.dataset.browserState === "${state}"`);
		const control = (who: "idle" | "agent" | "human") =>
			browser.wait(`document.querySelector('${PANE} [data-browser-foot]')?.dataset.browserFoot === "${who}"`);
		/** Waits until the page has the size of its room, and its sharp picture too. */
		const fitted = () =>
			browser.wait(`(() => {
				const screen = document.querySelector('${SCREEN}');
				const image = screen?.querySelector("img");
				if (!image?.complete || !image.naturalWidth) return false;
				const room = screen.parentElement.getBoundingClientRect();
				const box = screen.getBoundingClientRect();
				return Math.abs(room.width - box.width) < 1 && Math.abs(room.height - box.height) < 1 &&
					Math.abs(image.naturalWidth / box.width - 2) < 0.01;
			})()`);
		/** What of the panel, or of a popup, is cut off or lies outside of it; nothing may. */
		const whole = async () => {
			const bad = await browser.evaluate<string[]>(`(() => {
				const bad = [];
				for (const root of document.querySelectorAll('${PANE}, [data-browser-sizes]')) {
					const all = root.getBoundingClientRect();
					if (all.left < 0 || all.right > innerWidth || all.bottom > innerHeight) bad.push("outside the window");
					for (const e of root.querySelectorAll("button, input, textarea, h3, p, output")) {
						if (e.closest("nav") || !e.checkVisibility()) continue;
						const r = e.getBoundingClientRect();
						if (r.left < all.left || r.right > all.right || r.bottom > all.bottom) bad.push("outside: " + e.outerHTML.slice(0, 160));
						if (e.tagName !== "INPUT" && e.scrollWidth > e.clientWidth + 1) bad.push("cut: " + e.outerHTML.slice(0, 160));
					}
				}
				return bad;
			})()`);
			assert.deepEqual(bad, []);
		};
		/** Pictures what is shown in each look. */
		const looks = async (name: string, width: Width | "phone") => {
			for (const look of LOOKS) {
				await browser.colorScheme(look);
				await still(browser);
				await browser.screenshot(join(SHOTS, `${name}-${look}-${width}.png`));
			}
		};
		/** Where the title stands in the first state without a page: there it stays in all of them. */
		const titles = new Map<Width, number>();
		const steady = async (width: Width) => {
			const title = `document.querySelector('${PANE} h3')`;
			const top = await browser.evaluate<number | null>(`${title}?.getBoundingClientRect().top ?? null`);
			if (top === null) return;
			assert.ok(
				Math.abs(top - (titles.get(width) ?? top)) <= 1,
				`the title at ${top}, before at ${titles.get(width)}`,
			);
			titles.set(width, top);
		};
		/** Goes to both widths, has `ready` make the state there, and pictures it. */
		const draw = async (state: string, ready: (width: Width) => Promise<unknown>, done?: () => Promise<unknown>) => {
			for (const width of ["wide", "narrow"] as const) {
				await browser.size(WIDTHS[width]);
				await browser.wait(
					`document.querySelector('${PANE}')?.offsetWidth ${width === "wide" ? "> 416" : "< 330"}`,
				);
				await ready(width);
				await whole();
				await steady(width);
				await looks(`browser-${state}`, width);
				await done?.();
			}
		};
		/** Opens the panel as a person does: from Framelift's list of apps, or without it from the side area's "+". */
		const open = async () => {
			await page.open(`${made.path}?app=pi.coding.app`);
			await browser.wait(
				`[...document.querySelectorAll("[data-coding-add], [data-frame-panel-toggle]")].some((e) => e.checkVisibility())`,
			);
			const plus = await browser.evaluate<boolean>(
				`[...document.querySelectorAll("[data-coding-add]")].some((e) => e.getClientRects().length > 0)`,
			);
			await browser.click(plus ? "[data-coding-add]" : "[data-frame-panel-toggle]");
			const item = `[...document.querySelectorAll('[role="menu"] *, [role="dialog"] *, [data-frame-apps] *')]
				.filter((e) => e.textContent.trim() === "Browser").at(-1)`;
			await browser.wait(`${item} !== undefined`);
			await browser.evaluate(`${item}.setAttribute("data-test-browser", "")`);
			await browser.click("[data-test-browser]");
			await browser.wait(`document.querySelector('${PANE}') !== null`);
			// The chat is in the picture too, but for a phone, where the panel covers it.
			if (viewport === PHONE) return;
			await browser.wait(
				`document.querySelector('[aria-label="Conversation"]')?.innerText.includes("Start of conversation")`,
			);
		};
		const typeAddress = async (text: string) => {
			await browser.type(ADDRESS, text);
			await browser.enter();
		};
		const handBack = async () => {
			await browser.click(`${PANE} [data-browser-hand-back]`);
			await control("idle");
		};
		/** Points at the page's button while commenting, and writes. */
		const comment = async (where: "beside" | "foot") => {
			await browser.click(`${PANE} [data-browser-comment]`);
			await control("human");
			const script = `(() => { const r = document.querySelector("#buy").getBoundingClientRect();
				return [r.x + r.width / 2, r.y + r.height / 2, innerWidth, innerHeight]; })()`;
			const { result } = await run("owner", { action: "evaluate", script });
			const [x = 0, y = 0, width = 1, height = 1] = result as number[];
			const box = await browser.box(SCREEN);
			const at = { x: box.x + (x * box.width) / width, y: box.y + (y * box.height) / height };
			for (const type of ["mousePressed", "mouseReleased"])
				await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
			await browser.wait(`document.querySelector('${CARD}')?.dataset.browserCard === "${where}"`);
			await browser.wait(`document.activeElement?.matches('${CARD} textarea')`);
			await browser.call("Input.insertText", { text: "Make this one louder" });
		};
		/** Drops the card, ends commenting and gives the page back to Pi. */
		const endComment = async () => {
			await browser.click(`${CARD} [data-browser-discard]`);
			await browser.click(`${PANE} [data-browser-comment]`);
			await handBack();
		};
		const noErrors = () => {
			assert.deepEqual(serverErrors(server), []);
			assert.deepEqual(server.pageErrors, []);
		};
		return {
			page,
			browser,
			server,
			session,
			path: made.path,
			data,
			run,
			shown,
			control,
			fitted,
			whole,
			looks,
			draw,
			open,
			typeAddress,
			handBack,
			comment,
			endComment,
			noErrors,
		};
	}

	it("draws every state, dark and light, wide and narrow", async (t) => {
		const undo = undoing(t);
		const { promise, resolve: there } = Promise.withResolvers<void>();
		chromiumThere = promise;
		undo(there);
		// Playwright's folder of browsers is empty, and the server it fetches them from is this computer.
		const browsers = await realpath(await mkdtemp(join(tmpdir(), "browser-none-")));
		undo(() => rm(browsers, { recursive: true, force: true, maxRetries: 3 }));
		let broken = false;
		const downloads = createServer((_, response) => {
			if (broken) return response.destroy();
			// 194 MB, of which less than a half comes.
			response.writeHead(200, { "content-length": 194 * 1024 * 1024 });
			response.write(Buffer.alloc(82 * 1024 * 1024));
		});
		undo(() => {
			downloads.closeAllConnections();
			downloads.close();
		});
		const real: (() => unknown)[] = [];
		const back = () => real.forEach((step) => void step());
		undo(back);
		environment((step) => void real.push(step), {
			PLAYWRIGHT_BROWSERS_PATH: browsers,
			PLAYWRIGHT_DOWNLOAD_HOST: `http://${await listening(downloads)}`,
		});
		const panel = await start(undo, ["facelift", "framelift", "tasks", "graph", "pig", "browser"]);
		const { browser, run, shown, fitted, draw, handBack } = panel;

		await panel.open();
		await draw("missing", () => shown("missing"));
		// The package is the tests' own; what is left to fetch is Chromium.
		await givePlaywright(panel.data);
		await browser.click(`${PANE} [data-browser-install]`);
		await draw("downloading", async () => {
			await shown("downloading");
			await browser.wait(`document.querySelector('${PANE} [role=meter]')?.ariaValueNow >= 40`);
		});
		broken = true;
		downloads.closeAllConnections();
		await draw("failed", () => shown("failed"));
		// What a download leaves: the folder of Playwright's Chromium, here a link to the one of this computer.
		const executable = (await testChromium()).executablePath().split(sep);
		const chromium = executable.slice(0, executable.findLastIndex((part) => /^chromium-\d+$/.test(part)) + 1);
		await symlink(chromium.join(sep), join(browsers, basename(chromium.join(sep))));
		await shown("blank");
		// This server's Playwright is loaded, and keeps its folder.
		back();
		there();
		await draw("blank", () => shown("blank"));

		await panel.typeAddress(url);
		await shown("page");
		await draw("control", async () => {
			await fitted();
			await panel.control("human");
		});
		await handBack();
		await draw("page", fitted);
		await draw(
			"size",
			async () => {
				await fitted();
				await browser.click(`${PANE} [data-browser-size]`);
				await browser.wait(`document.querySelector("[data-browser-sizes]") !== null`);
				await sleep(300);
			},
			async () => {
				await browser.escape();
				await browser.wait(`document.querySelector("[data-browser-sizes]") === null`);
			},
		);
		await run("agent", { action: "reload" });
		await draw(
			"tools",
			async () => {
				await browser.click(`${PANE} [data-browser-more]`);
				await browser.click("[data-browser-menu-item=tools]");
				await browser.wait(
					`document.querySelector('${PANE} [data-browser-output]')?.textContent.includes("4 chairs in the shop")`,
				);
				await fitted();
			},
			() => browser.click(`${PANE} [data-browser-drawer-close]`),
		);
		await draw(
			"comment",
			async (width) => {
				await fitted();
				await panel.comment(width === "wide" ? "beside" : "foot");
			},
			panel.endComment,
		);
		await run("agent", { action: "new", url: `http://${url}/bag` });
		await browser.wait(`document.querySelectorAll('${PANE} [data-browser-tab]').length === 2`);
		await draw("tabs", fitted);

		await run("agent", { action: "navigate", url: `http://${url}/` });
		// The profile's lock names the process: Chromium dies as it would by itself.
		const profile = (await readdir(panel.data, { recursive: true })).find((path) => /SingletonLock$/.test(path));
		assert(profile, "Chromium's profile");
		const pid = Number((await readlink(join(panel.data, profile))).split("-").at(-1));
		assert(pid > 1);
		// Pi is at work in the page, whose foot must not go on saying so once there is none.
		const using = assert.rejects(run("agent", { action: "evaluate", script: "new Promise(() => {})" }));
		await panel.control("agent");
		await browser.evaluate(`(() => {
			const pane = document.querySelector('${PANE}');
			const look = () => {
				const words = pane.querySelector("[data-browser-foot] output").textContent;
				if (pane.dataset.browserState === "ended") (window.footAfterEnd ??= []).push(words);
			};
			new MutationObserver(look).observe(pane, { attributes: true, childList: true, characterData: true, subtree: true });
		})()`);
		process.kill(pid, "SIGKILL");
		await using;
		await draw("crashed", () => shown("ended"));
		assert.deepEqual(await browser.evaluate("[...new Set(window.footAfterEnd)]"), [""]);
		await browser.click(`${PANE} [data-browser-again]`);
		await shown("page");
		await handBack();

		await person(panel.server, { name: "Guest", in: [panel.session] }, context);
		await draw("refused", () => shown("refused"));

		// The neighbours, in the same window.
		const beside = async (app: string, part: string, ready: () => Promise<unknown>) => {
			await browser.size(WIDTHS.wide);
			await panel.page.open(`${panel.path}/-/~side/${part}?app=pi.coding.app`);
			await ready();
			for (const width of ["wide", "narrow"] as const) {
				await browser.size(WIDTHS[width]);
				await sleep(300);
				await panel.looks(app, width);
			}
		};
		await beside("tasks", "local.tasks.pane", async () => {
			await browser.wait(`document.querySelector('[data-tasks-pane] [data-tasks="ready"]') !== null`);
			await browser.click("[data-tasks-new]");
			await browser.type("[data-tasks-title]", "Pictures for the oak chair");
			await browser.click("[data-tasks-save]");
			await browser.wait(`document.querySelector("[data-tasks-card]") !== null`);
		});
		await beside("pig", "forktheseguys.pig.pane/chairs.html", () =>
			browser.wait(`document.querySelector("[data-pig-pane] iframe")?.contentWindow
				?.document.querySelector(".surface iframe") != null`),
		);
		panel.noErrors();
	});

	// Beside each other and the case above, once Playwright's own folder of browsers is back.
	describe("with Chromium there", { concurrency: 2 }, () => {
		it("works on a phone", async (t) => {
			const panel = await start(undoing(t), ["facelift", "framelift", "tasks", "graph", "pig", "browser"], PHONE);
			await chromiumThere;
			const { browser, shown, whole, looks } = panel;
			const draw = async (state: string) => {
				await whole();
				await looks(`browser-${state}`, "phone");
			};
			await panel.open();
			await shown("missing");
			assert.equal((await browser.box(PANE)).width, PHONE.width);
			await draw("missing");
			await givePlaywright(panel.data);
			await shown("blank");
			await draw("blank");
			await panel.typeAddress(url);
			await shown("page");
			await panel.fitted();
			await panel.handBack();
			await draw("page");
			await panel.comment("foot");
			await draw("comment");
			await panel.endComment();
			panel.noErrors();
		});

		it("works the same with Framelift and Facelift off", async (t) => {
			const panel = await start(undoing(t), ["tasks", "graph", "pig", "browser"]);
			await chromiumThere;
			const { browser, run, shown, fitted, draw } = panel;
			await panel.open();
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-frame-apps], [data-frame-panel-toggle]")`),
				null,
			);
			await draw("alone-missing", () => shown("missing"));
			await givePlaywright(panel.data);
			await shown("blank");
			await panel.typeAddress(url);
			await shown("page");
			await fitted();
			await draw("alone-control", async () => {
				await fitted();
				await panel.control("human");
			});
			await assert.rejects(run("agent", { action: "read" }), /human control/);
			await panel.handBack();
			assert.match(String((await run("agent", { action: "read" })).result), /Good chairs/);
			await draw("alone-page", fitted);
			await draw(
				"alone-comment",
				async (width) => {
					await fitted();
					await panel.comment(width === "wide" ? "beside" : "foot");
				},
				panel.endComment,
			);
			await panel.comment("foot");
			await browser.click(`${CARD} [data-browser-send]`);
			await browser.wait(
				`document.querySelector('[aria-label="Conversation"]').innerText.includes("Make this one louder")`,
			);
			await panel.handBack();
			panel.noErrors();
		});
	});
});
