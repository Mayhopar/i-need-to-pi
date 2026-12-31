// The server: one engine and one installer for the whole Pi, asked by the owner's panel and the agents' tools. Every command
// is checked against the live session first.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { join } from "node:path";
import { allow, contribute, defineFacet, deny, invalid, isChordError } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { browserScope, refusalFor } from "./access.ts";
import { BrowserEngine } from "./engine.ts";
import { Installer } from "./install.ts";
import { messages } from "./messages.ts";
import { BROWSER_SWITCHES, Browser, BrowserToolsKind } from "./own.ts";
import { browserPlugin } from "./plugin.ts";
import type { Reply, Scope } from "./protocol.ts";

const switches = browserPlugin.thingValue(BrowserToolsKind, "switches", switchesValue(BROWSER_SWITCHES));
const present = allow({});
const absent = deny("Browser: access denied", messages.message("denied"));

export default defineFacet((host) => {
	serveToolSwitches(host, BrowserToolsKind, BROWSER_SWITCHES, switches);
	// The engine belongs to this facet, not the page's transient remote hold.
	let running: { installer: Installer; engine: BrowserEngine } | undefined;
	contribute(host, browserPlugin.id("runtime"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async () => {
				const folder = join(runtime.value.dataDir, browserPlugin.name);
				const installer = new Installer(folder);
				running = { installer, engine: new BrowserEngine(folder, () => installer.chromium()) };
				return running;
			},
			async ({ installer, engine }) => {
				await Promise.all([installer.stop(), engine.close()]);
			},
		);
	});
	host.serve(
		Browser,
		({ session }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			return {
				run: async ({ conversation, command }, ctx) => {
					let scope: Scope;
					try {
						scope = await browserScope(things, session, conversation, ctx);
					} catch (error) {
						const refused = command.action === "state" ? refusalFor(error, ctx.principal) : undefined;
						if (refused) return JSON.stringify({ refused } satisfies Reply);
						throw error;
					}
					if (!running) throw invalid("args", "Browser is not ready");
					const { installer, engine } = running;
					try {
						if (command.action === "install") {
							if (scope.agent) throw new Error("Only the owner can install Chromium.");
							installer.start();
							return JSON.stringify({ installation: installer.now() });
						}
						const installation = installer.now();
						if (installation) return JSON.stringify({ installation });
						return JSON.stringify(await engine.run(scope, command));
					} catch (error) {
						if (isChordError(error)) throw error;
						const reason = error instanceof Error ? error.message : "Browser action failed";
						throw invalid("args", reason, { message: messages.message("error", reason) });
					}
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				const answers = givesTo(self, session, callerOfPrincipal(principal));
				return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? present : absent));
			},
		},
	);
});
