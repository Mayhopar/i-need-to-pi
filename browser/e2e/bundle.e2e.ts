// The bundle as somebody installs it: a copy of what `package.json` lists, in a folder with no `node_modules` in it or above
// it, loaded as one source. Every plugin is on, and Browser, with nothing of Playwright on the computer, asks for Chromium.
//   CHROMIUM_BIN=… PI_ROAM_BROWSER_TESTS=1 node --disable-warning=ExperimentalWarning \
//     --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 browser/e2e/bundle.e2e.ts

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, ids, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { environment, localServer, undoing } from "../test/kit.ts";

const ROOT = join(import.meta.dirname, "../..");
const PANE = "[data-browser-pane]";

/** Everything the case makes. It goes last: the page's Chromium is in there too, and closes after the case. */
let root: string;
after(() => (root ? rm(root, { recursive: true, force: true, maxRetries: 3 }) : undefined));

it(
	"the bundle without node_modules loads every plugin, and Browser asks for Chromium",
	{
		skip: BROWSER_SKIP,
	},
	async (t) => {
		const undo = undoing(t);
		// Not in the run's temporary folder: that may lie in a checkout, below its `node_modules`.
		root = await realpath(await mkdtemp("/tmp/browser-bundle-"));
		const bundle = join(root, "i-need-to-pi");
		const { chord } = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
		const plugins: string[] = chord.plugins;
		await mkdir(bundle);
		await cp(join(ROOT, "package.json"), join(bundle, "package.json"));
		for (const name of plugins)
			await cp(join(ROOT, name), join(bundle, name), {
				recursive: true,
				filter: (path) => !["test", "e2e", "node_modules"].includes(basename(path)),
			});
		for (let folder = bundle; ; folder = dirname(folder)) {
			assert.equal(existsSync(join(folder, "node_modules")), false, folder);
			if (folder === dirname(folder)) break;
		}
		const browsers = join(root, "browsers");
		const temporary = join(root, "tmp");
		for (const folder of [browsers, temporary]) await mkdir(folder);
		// The test server links the bundle into the temporary folder, so that has to be outside too.
		environment(undo, { PLAYWRIGHT_BROWSERS_PATH: browsers, TMPDIR: temporary });

		const page = await openPage(
			{
				...localServer,
				plugins: [bundle],
				as: owner,
				viewport: { width: 1600, height: 960, phone: false },
				colorScheme: "dark",
				ownServer: "a copy of the bundle",
			},
			context,
		);
		undo(() => page.close(context));
		const { browser, server } = page;
		const client = await server.client(page.as, context);
		const rows = await client.root(async (ctx) => {
			const control = await ctx.get(ControlPlugins, {});
			return (await until(control.plugins, () => true, ctx)).rows;
		}, context);
		assert.equal(plugins.length, 11);
		for (const name of plugins) {
			const manifest = JSON.parse(await readFile(join(bundle, name, "plugin.json"), "utf8"));
			const row = rows.find((each) => each.manifest?.name === manifest.name);
			assert.equal(row?.state.kind, "loaded", manifest.name);
		}

		const chat = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await things.pi({}, ctx);
			const input = { folder: ids.folder(server.home) };
			const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx);
			const made = await makeWorkspace(things, SessionWorkspace, { workspace, name: "Chat", input: {}, by }, ctx);
			return `/w/${pi}/${workspace}/${made.workspace}`;
		}, context);
		await page.open(`${chat}?app=pi.coding.app`);
		await browser.click("[data-frame-panel-toggle]");
		const item = `[...document.querySelectorAll("[data-frame-apps] *")].filter((e) => e.textContent.trim() === "Browser").at(-1)`;
		await browser.wait(`${item} !== undefined`);
		await browser.evaluate(`${item}.setAttribute("data-test-browser", "")`);
		await browser.click("[data-test-browser]");
		await browser.wait(`document.querySelector('${PANE}')?.dataset.browserState === "missing"`);
		assert.equal(await browser.text(`${PANE} [data-browser-install]`), "Install");
		// Asked for, not fetched.
		assert.deepEqual(await readdir(join(server.dataDir, "forktheseguys.browser")).catch(() => []), []);
		assert.deepEqual(await readdir(browsers), []);
	},
);
