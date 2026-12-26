// Open project on Pi Roam's own test server, in headless Chromium, the whole bundle loaded: the ways to it, the project
// made, the one a folder already has, Cancel, a second window, a refusal, and Pi's form where no window opens.
//
// macOS's window itself isn't shown: a stand-in for `osascript`, first on the PATH, answers what each case writes down.
//
// Not part of `node --test open-project/test/`: it needs a Mac, Pi Roam installed beside the bundle (`node_modules`),
// Pi's Node and a Chromium (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 open-project/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, RolePlaces, until } from "@earendil-works/pi-roam/v1";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";

const MORE = "[data-coding-new-more]";
const ENTRY = '[data-coding-new-entry="pi.coding.project"]';
const ANY = '[data-coding-new-entry="any"]';
const SHEET = "[data-things-add-thing]";
const FORM = "[data-coding-project-make]";
const FRAME = "[data-sheet-frame]";
const WHERE = "[data-coding-where]";
const CHANGE_FOLDER = "[data-coding-start-change-folder]";
const FOLDER = "[data-coding-start] [data-sessions-location], main [data-sessions-location]";
const MENU = "[data-command-menu]";
const MENU_INPUT = '[role="dialog"] input';

/** What the stand-in does: print `print` and exit `code`; `wait`: first stay up until it is closed. */
type Answer = { readonly print?: string; readonly code?: number; readonly wait?: true };

describe("open project", { skip: BROWSER_SKIP || process.platform !== "darwin" }, () => {
	let page: OpenedPage;
	let root: string;
	let path: string | undefined;

	const js = <T>(code: string) => page.browser.evaluate<T>(code);
	const exists = (selector: string) => js<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const waitFor = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const waitGone = (selector: string) =>
		page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
	const shot = (name: string) => page.browser.screenshot(join(SHOTS, `open-project-${name}.png`));
	const answer = (next: Answer) => writeFile(join(root, "answer.json"), JSON.stringify(next));
	const picks = (folder: string) => answer({ print: JSON.stringify(folder) });
	/** The windows opened so far, one line each: `open`, then `closed` for one closed from outside. */
	const windows = async () => (await readFile(join(root, "log"), "utf8").catch(() => "")).split("\n").filter(Boolean);
	const logged = async (line: "open" | "closed", count: number) => {
		for (let tries = 0; (await windows()).filter((each) => each === line).length < count; tries += 1) {
			assert.ok(tries < 200, `not ${count} times ${line}: ${await windows()}`);
			await new Promise((done) => setTimeout(done, 25));
		}
	};
	const windowOpened = (count: number) => logged("open", count);
	const windowClosed = (count: number) => logged("closed", count);
	const newFolder = async (name: string) => {
		await mkdir(join(root, name), { recursive: true });
		return join(root, name);
	};
	/** The person's projects, by name with the folder their sessions start in. */
	const projects = () =>
		page.server.host.root(async (ctx) => {
			const client = await page.server.client(page.as, context);
			const rows = await client.root(async (own) => {
				const places = await own.get(RolePlaces, {
					under: PI_WORKSPACE,
					kind: "pi.coding.project",
					containers: false,
					makes: "",
					activity: false,
				});
				return (await until(places.list, () => true, own)).rows;
			}, context);
			return Promise.all(
				rows.map(async ({ workspace, name }) => {
					const { location } = await nearestDefaults(workspace, ctx);
					return { workspace, name, folder: location?.kind === "folder" ? location.location.folder : undefined };
				}),
			);
		}, context);
	/** ⋯ beside New, then its entry. */
	const fromMenu = async (entry = ENTRY) => {
		await page.browser.click(MORE);
		await waitFor(entry);
		await page.browser.click(entry);
		await waitGone("[data-coding-new-menu]");
	};
	/** The command menu, by its key. */
	const commandMenu = async () => {
		for (const type of ["rawKeyDown", "keyUp"])
			await page.browser.call("Input.dispatchKeyEvent", {
				type,
				modifiers: 4,
				key: "k",
				code: "KeyK",
				windowsVirtualKeyCode: 75,
			});
		await waitFor(MENU_INPUT);
	};
	/** The start screen's list of projects, then its Choose a folder…. */
	const chooseFolder = async () => {
		await page.browser.click(WHERE);
		await waitFor(MENU_INPUT);
		await page.browser.type(MENU_INPUT, "choose a folder");
		await page.browser.wait(
			`document.querySelector(${JSON.stringify(MENU)})?.innerText.includes('Choose a folder…')`,
		);
		await page.browser.enter();
	};
	const home = async () => {
		await page.open("/?app=pi.coding.app");
		await waitFor(MORE);
	};

	before(async () => {
		root = await realpath(await mkdtemp(join(tmpdir(), "open-project-")));
		await writeFile(
			join(root, "osascript.cjs"),
			[
				'const { appendFileSync, readFileSync } = require("node:fs");',
				`const answer = JSON.parse(readFileSync(${JSON.stringify(join(root, "answer.json"))}, "utf8"));`,
				`const log = (line) => appendFileSync(${JSON.stringify(join(root, "log"))}, line + "\\n");`,
				'process.on("SIGTERM", () => { log("closed"); process.exit(143); });',
				'log("open");',
				"if (answer.wait) setInterval(() => {}, 1000);",
				"else { if (answer.print) console.log(answer.print); process.exitCode = answer.code ?? 0; }",
			].join("\n"),
		);
		// Started by the shell: a `#!` line can't hold the space in the path of Pi's own Node.
		await writeFile(
			join(root, "osascript"),
			`#!/bin/sh\nexec "${process.execPath}" "${join(root, "osascript.cjs")}"\n`,
			{ mode: 0o755 },
		);
		// A stand-in that can't start would let the real window onto the screen: tried first, by its own path.
		await answer({ print: "null" });
		assert.equal(execFileSync(join(root, "osascript"), { encoding: "utf8" }), "null\n");
		path = process.env.PATH;
		process.env.PATH = `${root}:${path}`;
		page = await openPage(
			{ plugins: [join(import.meta.dirname, "../..")], as: machineOwner, viewport: DESKTOP },
			context,
		);
	});

	after(async () => {
		process.env.PATH = path;
		await page?.close(context);
		await rm(root, { recursive: true, force: true });
	});

	beforeEach(async () => {
		await rm(join(root, "log"), { force: true });
		await home();
	});

	it("goes from the menu into a project named after the folder picked, with no form", async () => {
		const folder = await newFolder("webshop");
		await picks(folder);
		await page.browser.click(MORE);
		await waitFor(ENTRY);
		assert.equal(await page.browser.text(ENTRY), "Open project…");
		await shot("menu");
		await page.browser.click(ENTRY);
		await page.browser.wait("location.pathname.split('/').length > 3");
		const [made, ...others] = await projects();
		assert.deepEqual(others, []);
		assert.deepEqual([made?.name, made?.folder], ["webshop", folder]);
		assert.ok((await js<string>("location.pathname")).includes(made!.workspace));
		assert.equal(await exists(FRAME), false);
		await page.browser.wait("document.body.innerText.includes('webshop')");
		await shot("opened");
		assert.deepEqual(page.browser.errors, []);
	});

	it("goes to the project a folder already has", async () => {
		const before = await projects();
		await picks(join(root, "webshop"));
		await fromMenu();
		await page.browser.wait(`location.pathname.includes(${JSON.stringify(before[0]!.workspace)})`);
		assert.deepEqual(await projects(), before);
	});

	it("does nothing on Cancel, and can be asked again", async () => {
		const before = await projects();
		const at = await js<string>("location.href");
		await answer({ print: "null" });
		await fromMenu();
		await windowOpened(1);
		await fromMenu();
		await windowOpened(2);
		assert.equal(await exists(FRAME), false);
		assert.equal(await js<string>("location.href"), at);
		assert.deepEqual(await projects(), before);
	});

	it("opens from Cmd+K", async () => {
		await answer({ print: "null" });
		await commandMenu();
		await page.browser.type(MENU_INPUT, "open project");
		await page.browser.wait("document.body.innerText.includes('Open project…')");
		await shot("command");
		await page.browser.enter();
		await windowOpened(1);
		assert.equal(await exists(FORM), false);
	});

	it("picks the project on the start screen, asked from its list", async () => {
		const folder = await newFolder("bakery");
		await picks(folder);
		await page.browser.click(WHERE);
		await waitFor(MENU_INPUT);
		await page.browser.type(MENU_INPUT, "open project");
		await page.browser.wait("document.querySelector('[role=\"dialog\"]')?.innerText.includes('Open project…')");
		await page.browser.enter();
		await page.browser.wait(`document.querySelector(${JSON.stringify(WHERE)})?.innerText.includes('bakery')`);
		assert.ok((await projects()).some((project) => project.name === "bakery" && project.folder === folder));
	});

	it("picks the folder a chat starts in, from the list of projects", async () => {
		const before = await projects();
		const folder = await newFolder("notes");
		await picks(folder);
		await chooseFolder();
		await page.browser.wait(`document.querySelector(${JSON.stringify(WHERE)})?.innerText.includes('notes')`);
		await waitGone(MENU);
		await shot("folder");
		// A folder to work in, as Pi has it: no project comes of it.
		assert.deepEqual(await projects(), before);
		// Cancel keeps it.
		await answer({ print: "null" });
		await chooseFolder();
		await windowOpened(2);
		await waitGone(MENU);
		assert.match(await page.browser.text(WHERE), /notes/);
		assert.deepEqual(page.browser.errors, []);
	});

	it("picks another folder beside a project, and again from its name", async () => {
		await picks(await newFolder("webshop"));
		await fromMenu();
		await waitFor(CHANGE_FOLDER);
		await picks(await newFolder("branch"));
		await page.browser.click(CHANGE_FOLDER);
		await waitFor(FOLDER);
		await waitGone(MENU);
		assert.match(await page.browser.text(FOLDER), /branch/);
		await shot("beside-project");
		await picks(await newFolder("other"));
		await page.browser.click(FOLDER);
		await page.browser.wait(`document.querySelector(${JSON.stringify(FOLDER)})?.innerText.includes('other')`);
		assert.equal(await exists(MENU), false);
		assert.equal((await windows()).length, 3);
	});

	it("shows Pi's list of folders where the window can't open", async () => {
		await answer({ code: 1 });
		await chooseFolder();
		await page.browser.wait(
			`document.querySelector(${JSON.stringify(MENU)})?.innerText.includes('Folder on This device')`,
		);
		await shot("folder-list");
	});

	it("closes the window for a newer ask, and with its page", async () => {
		await answer({ wait: true });
		await fromMenu();
		await windowOpened(1);
		await commandMenu();
		await page.browser.type(MENU_INPUT, "open project");
		await page.browser.wait("document.body.innerText.includes('Open project…')");
		await page.browser.enter();
		await windowOpened(2);
		await windowClosed(1);
		assert.equal(await exists(FRAME), false);
		await page.open("/?app=pi.coding.app");
		await windowClosed(2);
	});

	it("says why a folder got no project", async () => {
		await picks(join(root, "gone"));
		await fromMenu();
		await waitFor(`${FRAME} [data-error-line]`);
		assert.match(
			await page.browser.text(`${FRAME} [data-error-line]`),
			/^There is no folder .+\/gone on this machine\.$/,
		);
		await shot("refused");
		await page.browser.escape();
		await waitGone(FRAME);
	});

	it("shows Pi's form where the window can't open", async () => {
		await answer({ code: 1 });
		await fromMenu();
		await waitFor(`${SHEET} ${FORM}`);
		await shot("form");
	});

	it("leaves the other add sheets to Pi", async () => {
		await fromMenu(ANY);
		await waitFor(SHEET);
		assert.deepEqual(await windows(), []);
	});

	it("is Pi's own New project on a page another device shows", async () => {
		const userAgent = await js<string>("navigator.userAgent");
		await page.browser.call("Emulation.setUserAgentOverride", {
			userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
		});
		try {
			await home();
			await page.browser.click(MORE);
			await waitFor(ENTRY);
			assert.match(await page.browser.text(ENTRY), /^New project/);
			await page.browser.click(ENTRY);
			await waitFor(`${SHEET} ${FORM}`);
			assert.deepEqual(await windows(), []);
		} finally {
			await page.browser.call("Emulation.setUserAgentOverride", { userAgent });
		}
	});
});
