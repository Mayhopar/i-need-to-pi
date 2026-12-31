// The installer for real: the package from registry.npmjs.org and Chromium from Playwright's servers, about 200 MB, into
// empty folders. Needs the network.
//   node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register \
//     --test --test-timeout=240000 browser/e2e/install.e2e.ts

import assert from "node:assert/strict";
import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Installer } from "../install.ts";
import { PLAYWRIGHT } from "../playwright.ts";
import { settled } from "../test/kit.ts";

async function folders(t: TestContext) {
	const root = await realpath(await mkdtemp(join(tmpdir(), "browser-e2e-")));
	const before = process.env.PLAYWRIGHT_BROWSERS_PATH;
	process.env.PLAYWRIGHT_BROWSERS_PATH = join(root, "browsers");
	t.after(async () => {
		if (before === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
		else process.env.PLAYWRIGHT_BROWSERS_PATH = before;
		await rm(root, { recursive: true, force: true, maxRetries: 3 });
	});
	return { root, data: join(root, "data"), browsers: join(root, "browsers") };
}

test("installs Playwright and Chromium for real into empty folders", async (t) => {
	const { root, data, browsers } = await folders(t);
	const installer = new Installer(data);
	t.after(() => installer.stop());
	assert.deepEqual(installer.now(), { kind: "missing" });
	installer.start();
	const percents: number[] = [];
	const missing = await settled(installer, (now) => {
		if (now.kind === "downloading" && now.percent !== undefined) percents.push(now.percent);
	});
	assert.equal(missing, undefined);
	assert(percents.length > 0);
	assert.deepEqual(
		percents,
		percents.toSorted((a, b) => a - b),
	);
	assert.deepEqual(await readdir(data), [`playwright-core-${PLAYWRIGHT.version}`]);

	const chromium = installer.chromium();
	assert(chromium);
	assert(chromium.executablePath().startsWith(browsers));
	const server = createServer((_, answer) => {
		answer.setHeader("content-type", "text/html");
		answer.end("<!doctype html><title>Here</title><h1>It runs</h1>");
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const address = server.address();
	assert(address && typeof address !== "string");
	const context = await chromium
		.launchPersistentContext(join(root, "profile"), { channel: "chromium", chromiumSandbox: true, headless: true })
		.catch((error) => {
			server.close();
			throw error;
		});
	try {
		const page = await context.newPage();
		await page.goto(`http://127.0.0.1:${address.port}/`);
		assert.equal(await page.title(), "Here");
		assert.equal(await page.locator("h1").textContent(), "It runs");
	} finally {
		await context.close();
		server.closeAllConnections();
		server.close();
	}
});

test("refuses the real package under a wrong checksum", async (t) => {
	const { data } = await folders(t);
	const integrity = `sha512-${Buffer.alloc(64).toString("base64")}`;
	const installer = new Installer(data, { ...PLAYWRIGHT, integrity });
	t.after(() => installer.stop());
	installer.start();
	assert.deepEqual(await settled(installer), { kind: "failed", why: "changed" });
	assert.deepEqual(await readdir(data), []);
	assert.equal(installer.chromium(), undefined);
});
