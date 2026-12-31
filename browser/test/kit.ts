// What the tests share: the plugin's folder, and a real Playwright, one for the whole repository, fetched once by the
// plugin's own code.

import { cp, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { OpenedPage, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { Installer } from "../install.ts";
import { type BrowserType, PLAYWRIGHT } from "../playwright.ts";
import type { Installation } from "../protocol.ts";

/** The plugin, as a test server loads it. */
export const ROOT = join(import.meta.dirname, "..");
/** Undoes a test's steps once it is over, the last first: a server is closed before its folders go. */
export function undoing(t: TestContext): (undo: () => unknown) => void {
	const steps: (() => unknown)[] = [];
	t.after(async () => {
		for (const undo of steps.reverse()) await undo();
	});
	return (undo) => void steps.push(undo);
}

/** Sets variables of this process, which a test server is in; `undo` gets how they are set back. */
export function environment(undo: (step: () => unknown) => void, values: Readonly<Record<string, string>>): void {
	for (const [name, value] of Object.entries(values)) {
		const old = process.env[name];
		process.env[name] = value;
		undo(() => {
			if (old === undefined) delete process.env[name];
			else process.env[name] = old;
		});
	}
}

/**
 * A test server without the built-in plugins that listen on a socket in the temporary folder: a long path to that folder,
 * as a checkout's own has, is too long for one. The browser only uses This device.
 */
export const localServer = { leaveOut: ["ssh", "radius"] };

/**
 * What went wrong on such a server. Its backups wait for the Radius left out above, which is reported once they waited for
 * long, as in a slow run: after 5 s as `unbound_long` on Pi Roam 1.10, after a minute as `parked_long` on 1.12. That wait
 * says nothing about the browser.
 */
export function serverErrors(server: TestServer) {
	return server.errors.filter((found) => {
		if (found.kind !== "host") return true;
		const { error } = found;
		if (error.kind !== "unbound_long" && error.kind !== "parked_long") return true;
		return error.waitingFor !== "registry pi.radius.access";
	});
}

/** Waits until nothing moves any more: colours fade into each other, and popups in. What turns for ever may go on. */
export async function still(browser: OpenedPage["browser"]): Promise<void> {
	await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(1))))");
	await browser.wait(
		`document.getAnimations().every((e) => e.playState !== "running" || e.effect?.getComputedTiming().endTime === Infinity)`,
	);
}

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

/** That Playwright's browser type, for a test that needs no server. */
export async function testChromium(): Promise<BrowserType> {
	const chromium = new Installer(await playwrightFolder()).chromium();
	if (!chromium) throw new Error("No Chromium for the tests");
	return chromium;
}

/** Puts a copy of it into `folder`, a test server's data folder for the plugin (`<dataDir>/forktheseguys.browser`). */
export async function givePlaywright(folder: string): Promise<void> {
	const shared = await playwrightFolder();
	await mkdir(folder, { recursive: true });
	// Whole at once, as the installer does it: a server that is asked meanwhile would load half a package.
	const copy = join(folder, `${PACKAGE}.copy`);
	await cp(join(shared, PACKAGE), copy, { recursive: true });
	await rename(copy, join(folder, PACKAGE));
}
