// The new version's card on Pi Roam's own test server, in headless Chromium: beside the whole
// bundle, and alone, installed from a git repository and updated to its next commit by the card's button.
//
// GitHub isn't asked: `fetch` is stood in for, for the changelog's address alone, and answers what each case sets.
//
// Not part of `node --test version/test/`: it needs Pi Roam installed beside the bundle (`node_modules`), Pi's Node, git
// and a Chromium (`CHROMIUM_BIN`). The screenshots go to `PI_ROAM_SHOTS` (else `/tmp/pi-roam-shots/`).
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 version/e2e/page.e2e.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";
import manifest from "../plugin.json" with { type: "json" };

const BUNDLE = join(import.meta.dirname, "../..");
const REPOSITORY = "https://github.com/forktheseguys/i-need-to-pi";
const RUNNING = "[data-version-running]";
const CARD = "[data-version-card]";
const FOOT = "[data-coding-rail-foot]";

const NEXT = `# Changelog

## [99.1.0]

- Search in the task board.
- A chat's menu can copy its whole text, with the tool calls left out, so it goes into a mail or an issue as it is and nobody has to tidy it up.

## [99.0.0]

- Windows and Linux open their own folder window.
- Not shown: a fourth line.

## [${manifest.version}]

- Not shown: what runs already.
`;

/** What GitHub answers: a changelog, or `undefined` for no connection. How often it was asked. */
let github: string | undefined;
let asked = 0;
const realFetch = globalThis.fetch;

function standIn(): void {
	globalThis.fetch = (async (input, init) => {
		const url = String(input instanceof Request ? input.url : input);
		if (!url.startsWith("https://raw.githubusercontent.com/forktheseguys/i-need-to-pi/")) return realFetch(input, init);
		asked += 1;
		if (github === undefined) throw new TypeError("fetch failed");
		return new Response(github, { status: github.startsWith("404") ? 404 : 200 });
	}) as typeof fetch;
}

function on(page: () => OpenedPage) {
	const js = <T>(code: string) => page().browser.evaluate<T>(code);
	return {
		js,
		exists: (selector: string) => js<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		waitFor: (selector: string) =>
			page().browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		waitGone: (selector: string) =>
			page().browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`),
		href: (selector: string) => js<string>(`document.querySelector(${JSON.stringify(selector)}).href`),
		shot: (name: string) => page().browser.screenshot(join(SHOTS, `version-${name}.png`)),
		home: async () => {
			await page().open("/?app=pi.coding.app");
			await page().browser.wait(`document.querySelector("[data-coding-app]") !== null`);
		},
	};
}

describe("no new version", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	const { exists, waitFor, shot, home } = on(() => page);

	before(async () => {
		standIn();
		page = await openPage(
			{ plugins: [BUNDLE], as: machineOwner, viewport: DESKTOP, colorScheme: "dark", ownServer: "one check a day" },
			context,
		);
	});
	after(async () => {
		await page?.close(context);
		globalThis.fetch = realFetch;
	});

	it("leaves the sidebar as it is, also while GitHub can't be reached", async () => {
		await home();
		await waitFor(FOOT);
		await new Promise((done) => setTimeout(done, 500));
		assert.ok(asked > 0);
		for (const part of [CARD, RUNNING, "[data-version-discuss]"]) assert.equal(await exists(part), false, part);
		await shot("none");
		assert.deepEqual(page.browser.errors, []);
	});
});

describe("a new version", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	const { js, exists, waitFor, waitGone, href, shot, home } = on(() => page);

	before(async () => {
		standIn();
		github = NEXT;
		asked = 0;
		page = await openPage(
			{ plugins: [BUNDLE], as: machineOwner, viewport: DESKTOP, colorScheme: "dark", ownServer: "one check a day" },
			context,
		);
	});
	after(async () => {
		await page?.close(context);
		globalThis.fetch = realFetch;
	});

	it("shows a card with what changed, and Download for a copy in a folder", async () => {
		await home();
		await waitFor(CARD);
		assert.match(await page.browser.text(CARD), /^I need to Pi 99\.1\.0 is out/);
		assert.equal(await page.browser.text(RUNNING), `You have ${manifest.version}`);
		assert.equal(
			await href("[data-version-discuss]"),
			"https://discord.com/channels/1456806362351669492/1585415875241054210",
		);
		assert.deepEqual(
			await js(`[...document.querySelectorAll("${CARD} li")].map((each) => each.innerText.slice(0, 20))`),
			["Search in the task b", "A chat's menu can co", "Windows and Linux op"],
		);
		assert.equal(await exists("[data-version-update]"), false);
		assert.equal(
			await href("[data-version-download]"),
			"https://github.com/forktheseguys/i-need-to-pi/archive/refs/heads/main.zip",
		);
		assert.equal(
			await href("[data-version-changes]"),
			"https://github.com/forktheseguys/i-need-to-pi/blob/main/version/CHANGELOG.md",
		);
		// An open tab's height, and the card's own acts end at its right.
		const box = (selector: string) =>
			js<{ height: number; left: number; right: number; top: number; bottom: number }>(
				`(({ height, left, right, top, bottom }) => ({ height, left, right, top, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
			);
		const [card, foot, words, notes, changes, discuss, download] = await Promise.all(
			[
				CARD,
				FOOT,
				RUNNING,
				`${CARD} li`,
				"[data-version-changes]",
				"[data-version-discuss]",
				"[data-version-download]",
			].map(box),
		);
		assert.ok(card!.bottom <= foot!.top, `${card!.bottom} above ${foot!.top}`);
		assert.deepEqual([discuss!.height, download!.height], [28, 28]);
		assert.deepEqual([notes!.left, changes!.left], [words!.left, words!.left]);
		assert.ok(changes!.right < discuss!.left && discuss!.right < download!.left, "one row, in this order");
		assert.ok(card!.right - download!.right < 12);
		await shot("card-dark");
		await page.browser.colorScheme("light");
		// The colors fade over.
		await new Promise((done) => setTimeout(done, 500));
		await shot("card-light");
		await home();
		await waitFor(CARD);
		assert.equal(asked, 1);
		assert.deepEqual(page.browser.errors, []);
	});

	it("gives way step by step where the card is narrow", async () => {
		const box = (selector: string) =>
			js<{ left: number; right: number; top: number; bottom: number; width: number; height: number }>(
				`(({ left, right, top, bottom, width, height }) => ({ left, right, top, bottom, width, height }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
			);
		const at = async (width: number) => {
			await js(`document.querySelector(${JSON.stringify(CARD)}).style.inlineSize = "${width}px"`);
			await shot(`narrow-${width}`);
			const [card, changes, discuss, download] = await Promise.all(
				[CARD, "[data-version-changes]", "[data-version-discuss]", "[data-version-download]"].map(box),
			);
			// The two buttons always in one row, inside the card.
			assert.equal(discuss!.top, download!.top);
			assert.ok(discuss!.left > card!.left && discuss!.right < download!.left && download!.right < card!.right);
			assert.deepEqual([discuss!.height, download!.height], [28, 28]);
			const above = changes!.bottom <= discuss!.top;
			// Below All changes they span the card: the first from where its words start, the second to the end.
			if (above) {
				assert.equal(discuss!.left, changes!.left);
				assert.ok(Math.abs(download!.right - (card!.right - (changes!.left - card!.left))) < 1);
			}
			const words = (selector: string) =>
				js<boolean>(
					`document.querySelector(${JSON.stringify(`${selector} span`)}).getBoundingClientRect().width > 1`,
				);
			return {
				above,
				discuss: (await words("[data-version-discuss]")) ? "words" : "icon",
				download: (await words("[data-version-download]")) ? "words" : "icon",
			};
		};
		assert.deepEqual(await at(287), { above: false, discuss: "words", download: "words" });
		assert.deepEqual(await at(224), { above: true, discuss: "words", download: "words" });
		assert.deepEqual(await at(180), { above: true, discuss: "icon", download: "words" });
		assert.deepEqual(await at(130), { above: true, discuss: "icon", download: "icon" });
		await js(`document.querySelector(${JSON.stringify(CARD)}).style.inlineSize = ""`);
		assert.deepEqual(page.browser.errors, []);
	});

	it("shows nothing in the collapsed sidebar", async () => {
		const shown = () => js<boolean>(`document.querySelector(${JSON.stringify(CARD)}).getClientRects().length > 0`);
		assert.equal(await shown(), true);
		await page.browser.click("[data-frame-sidebar-toggle]");
		await waitFor("[data-coding-sidebar][data-collapsed]");
		assert.equal(await shown(), false);
		// The toggle follows the content's edge a moment later: a click before that misses it.
		await page.browser.wait(
			`document.querySelector("[data-frame-sidebar-toggle]").getBoundingClientRect().left < 100`,
		);
		await page.browser.click("[data-frame-sidebar-toggle]");
		await waitGone("[data-coding-sidebar][data-collapsed]");
		assert.equal(await shown(), true);
	});

	it("shows nothing on a phone", async () => {
		await page.browser.size(PHONE);
		await waitGone(CARD);
		await page.browser.size(DESKTOP);
		await waitFor(CARD);
	});

	it("is gone after its ✕, also in a page opened later", async () => {
		await page.browser.click("[data-version-hide]");
		await waitGone(CARD);
		await home();
		await waitFor(FOOT);
		await new Promise((done) => setTimeout(done, 500));
		assert.equal(await exists(CARD), false);
		assert.deepEqual(page.browser.errors, []);
	});
});

describe("someone who isn't an owner", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	const { exists, waitFor, home } = on(() => page);

	before(async () => {
		standIn();
		github = NEXT;
		page = await openPage(
			{
				plugins: [BUNDLE],
				as: async (server) => {
					const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
					return person(server, { name: "Ada", in: [pi], role: "viewer" }, context);
				},
				viewport: DESKTOP,
				ownServer: "one check a day",
			},
			context,
		);
	});
	after(async () => {
		await page?.close(context);
		globalThis.fetch = realFetch;
	});

	it("sees no card", async () => {
		await home();
		await waitFor(FOOT);
		await new Promise((done) => setTimeout(done, 500));
		assert.equal(await exists(CARD), false);
		assert.deepEqual(page.browser.errors, []);
	});
});

describe("an installed copy", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let root: string;
	const { waitFor, waitGone, shot, home } = on(() => page);
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
			cwd: root,
			stdio: "pipe",
		});

	before(async () => {
		standIn();
		github = NEXT;
		root = await realpath(await mkdtemp(join(tmpdir(), "version-")));
		// The version alone, in Pi's own look.
		await cp(join(BUNDLE, "version"), join(root, "version"), { recursive: true });
		const bundle = JSON.parse(await readFile(join(BUNDLE, "package.json"), "utf8"));
		await writeFile(join(root, "package.json"), JSON.stringify({ ...bundle, chord: { plugins: ["version"] } }));
		git("init", "-q", "-b", "main");
		git("add", ".");
		git("commit", "-qm", "now");
		// The repository's own address, fetched from the one here.
		Object.assign(process.env, {
			GIT_CONFIG_COUNT: "1",
			GIT_CONFIG_KEY_0: `url.file://${root}.insteadOf`,
			GIT_CONFIG_VALUE_0: REPOSITORY,
		});
		page = await openPage(
			{ plugins: [], as: machineOwner, viewport: DESKTOP, colorScheme: "dark", ownServer: "installs plugins" },
			context,
		);
		const client = await page.server.client(page.as, context);
		await client.root(async (ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			const found = await plugins.lookUp({ source: REPOSITORY }, ctx);
			assert.equal(found.kind, "ready", JSON.stringify(found));
			if (found.kind !== "ready") return;
			const installed = await plugins.install({ ticket: found.ticket, turnOn: [] }, ctx);
			assert.equal(installed.kind, "installed", JSON.stringify(installed));
		}, context);
	});
	after(async () => {
		await page?.close(context);
		globalThis.fetch = realFetch;
		for (const name of ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"]) delete process.env[name];
		await rm(root, { recursive: true, force: true });
	});

	it("says so where there is nothing newer to install yet", async () => {
		await home();
		await waitFor("[data-version-update]");
		await shot("installed");
		await page.browser.click("[data-version-update]");
		await page.browser.wait(
			`document.querySelector("${CARD} [data-error-line]")?.innerText.startsWith("Pi found nothing")`,
		);
		await shot("nothing-newer");
	});

	it("updates to the version the card names, also where Pi's last check found a commit before it", async () => {
		await writeFile(join(root, "NOTES.md"), "Words alone.\n");
		git("add", ".");
		git("commit", "-qm", "words");
		const client = await page.server.client(page.as, context);
		await client.root(async (ctx) => {
			const [source] = await (await ctx.get(ControlPlugins, {})).checkUpdates({}, ctx);
			assert.equal(source?.update?.result.kind, "available");
		}, context);
		const file = join(root, "version/plugin.json");
		await writeFile(file, (await readFile(file, "utf8")).replace(manifest.version, "99.1.0"));
		git("commit", "-qam", "next");
		await page.browser.click("[data-version-update]");
		await waitGone(CARD);
		const version = await client.root(async (ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			const { rows } = await until(plugins.plugins, () => true, ctx);
			return rows.find((row) => row.manifest?.name === manifest.name)?.manifest?.version;
		}, context);
		assert.equal(version, "99.1.0");
		await shot("updated");
		assert.deepEqual(page.browser.errors, []);
	});
});
