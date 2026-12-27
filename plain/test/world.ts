// What the tests that need Pi Roam share: its test server with this plugin on it, a folder of its own for a chat to work
// in, and this device's machine. `null` where Pi Roam or its Node is missing, and those tests are skipped.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));

export const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/environments"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("@earendil-works/pi-roam/v1/worker"),
]).catch(() => null);
export const SKIP = kit === null ? "Pi Roam and its Node are needed" : false;

/** A test server with the plugin, a folder for chats and what closes both. */
export async function world() {
	const [v1, testing, environments, server] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	const folder = await realpath(await mkdtemp(join(tmpdir(), "plain-")));
	const t = await testing.testServer({ plugins: [ROOT, testing.TEST_MODEL_PROVIDER] }, context);
	const machine = await t.host.root(async (ctx) => {
		const device = await ctx.get(server.OneThing, { kind: environments.ThisDevice.name });
		return v1.until(device.thing, (id) => id !== undefined && id !== null, testing.within("this device", ctx));
	}, context);
	return {
		t,
		folder,
		context,
		at: {
			machine: machine as import("@earendil-works/pi-roam/v1/environments").MachineId,
			folder: testing.ids.folder(folder),
		},
		close: async () => {
			try {
				await t.close(context);
			} finally {
				await rm(folder, { recursive: true, force: true });
			}
		},
	};
}
