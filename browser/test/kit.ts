// What the tests share that need a real Playwright: one for the whole repository, fetched once by the plugin's own code.

import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Installer } from "../install.ts";
import { PLAYWRIGHT } from "../playwright.ts";
import type { Installation } from "../protocol.ts";

const SHARED = join(import.meta.dirname, "../../.pipeline-artifacts/playwright");
const PACKAGE = `playwright-core-${PLAYWRIGHT.version}`;

/** Waits until nothing is under way, and tells what is missing then. `seen` gets every answer on the way. */
export async function settled(installer: Installer, seen: (now: Installation) => void = () => {}) {
	for (;;) {
		const now = installer.now();
		if (now?.kind !== "downloading") return now;
		seen(now);
		await sleep(10);
	}
}

/**
 * A data folder with Playwright in it, its Chromium installed: `new Installer(await playwrightFolder()).chromium()`. The
 * first test to ask fetches what is missing. Several test processes may ask at once, as the installer allows for that.
 */
export async function playwrightFolder(): Promise<string> {
	const installer = new Installer(SHARED);
	installer.start();
	const missing = await settled(installer);
	if (missing) throw new Error(`No Playwright for the tests: ${JSON.stringify(missing)}`);
	return SHARED;
}

/** Puts a copy of it into `folder`, a test server's data folder for the plugin (`<dataDir>/forktheseguys.browser`). */
export async function givePlaywright(folder: string): Promise<void> {
	const shared = await playwrightFolder();
	await mkdir(folder, { recursive: true });
	await cp(join(shared, PACKAGE), join(folder, PACKAGE), { recursive: true });
}
