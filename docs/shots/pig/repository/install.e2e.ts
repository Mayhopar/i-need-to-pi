// Pig as a stranger gets it: installed from its repository by Pi itself, on a Pi with nothing else on it, and used.
//
// From GitHub as it is, or with `PIG_REPOSITORY` (a checkout's folder) from there, under the same address.
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=240000 docs/shots/pig/repository/install.e2e.ts

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";

const REPOSITORY = "https://github.com/forktheseguys/pig";
const LOCAL = process.env.PIG_REPOSITORY;
const PANE = "[data-pig-pane]";

describe("Pig, installed", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let folder: string;

	before(async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "stranger-")));
		if (LOCAL !== undefined)
			Object.assign(process.env, {
				GIT_CONFIG_COUNT: "1",
				GIT_CONFIG_KEY_0: `url.file://${LOCAL}.insteadOf`,
				GIT_CONFIG_VALUE_0: REPOSITORY,
			});
		page = await openPage(
			{ plugins: [], as: owner, viewport: DESKTOP, colorScheme: "dark", ownServer: "installs plugins" },
			context,
		);
	});
	after(async () => {
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("installs, and says who it is", async () => {
		const client = await page.server.client(page.as, context);
		await client.root(async (ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			const found = await plugins.lookUp({ source: "git:github.com/forktheseguys/pig" }, ctx);
			assert.equal(found.kind, "ready", JSON.stringify(found));
			if (found.kind !== "ready") return;
			const installed = await plugins.install({ ticket: found.ticket, turnOn: [] }, ctx);
			assert.equal(installed.kind, "installed", JSON.stringify(installed));
			const { rows } = await until(plugins.plugins, () => true, ctx);
			const row = rows.find((each) => each.manifest?.name === "forktheseguys.pig");
			assert.equal(row?.manifest?.title, "Pig");
			assert.match(row?.manifest?.description ?? "", /Short for Pigma/);
		}, context);
	});

	it("is under + in a chat, and makes a design", async () => {
		const { browser } = page;
		const chat = await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await things.pi({}, ctx);
			const project = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "Shop", input: { folder: ids.folder(folder) }, by },
				ctx,
			);
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project.workspace, name: "First chat", input: { model: null }, by },
				ctx,
			);
			return `/w/${pi}/${project.workspace}/${made.workspace}?app=pi.coding.app`;
		}, context);
		await page.open(chat);
		await browser.click("[data-coding-add]");
		await browser.wait("document.querySelector('[data-coding-add-item=\"forktheseguys.pig.pane\"]') !== null");
		await browser.click('[data-coding-add-item="forktheseguys.pig.pane"]');
		await browser.wait(
			`[...document.querySelectorAll('${PANE} img')].filter((each) => each.complete && each.naturalWidth > 0).length === 2`,
		);
		await browser.screenshot(join(SHOTS, "installed-empty.png"));
		await browser.click(`${PANE} [data-pig-new]`);
		await browser.type(`${PANE} [data-pig-name]`, "First");
		await browser.enter();
		await browser.wait(`document.querySelector('[data-pig-open]') !== null`);
		assert.match(await readFile(join(folder, "designs/First.html"), "utf8"), /^<div title="Board"/);
		await browser.screenshot(join(SHOTS, "installed-open.png"));
		assert.deepEqual(page.server.pageErrors, []);
	});
});
