// While a session's agent runs, asks for the limits of the subscriptions it may use. The sign-in is what Pi gives an
// agent for one request (`authorize`, Use); it goes to its own provider and is let go.

import { type Context, defineFacet, plugin, reportError } from "@earendil-works/pi-roam/v1";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { hold } from "@earendil-works/pi-roam/v1/worker";
import type * as Harness from "@earendil-works/pi-roam/v1/worker/harness";
import { type Account, LimitReports } from "./own.ts";
import { goesHome, readUsage } from "./usage.ts";

// Two public parts of Pi's, named here instead of imported from their contracts: Pi Roam 1.10.0 refuses to build a
// contract import when it was started through a path spelled in another case than the folder's. This is what
// `thingHarness(self, ModelProvider, part)` does. The fingerprint is the contract's this was built against; Pi checks it
// against its own and gives the plugin nothing when they differ.
const InterfaceParts: typeof Harness.InterfaceHarnessParts = plugin("pi.harness").registry("interface-parts", {
	version: 1,
});
const MODEL_PROVIDER: (typeof ModelProvider)["identity"] = {
	name: "pi.providers.model-provider" as (typeof ModelProvider)["name"],
	version: 1,
	fingerprint: "aaa780415a439bf4",
};

/** How often a worker looks whether limits are due (the server says, for all workers together). */
const LOOK_MS = 60_000;

const isType = (type: string): type is Account["type"] => type === "anthropic" || type === "openai-codex";

export default defineFacet((_host, self) => {
	let held: readonly Harness.InterfaceHeld<typeof ModelProvider>[] = [];
	const failed = new Set<string>();
	const look = async (context: Context) => {
		const reports = hold(LimitReports, {}, context);
		for (const { thing, ref, granted } of held) {
			const { authorize } = ref;
			const { providerType: type, method, status } = ref.info.value;
			if (!granted.has("use") || authorize === undefined || !isType(type)) continue;
			if (method !== "oauth" || status !== "signedIn") continue;
			try {
				if (!(await reports.due({ provider: thing }, context))) continue;
				const { auth } = await authorize({}, context);
				if (auth.apiKey === undefined || !goesHome(type, auth.baseUrl)) continue;
				const read = await readUsage(type, auth.apiKey, context.abortSignal);
				if (read.limits.length > 0)
					await reports.report({ provider: thing, type, ...read, at: Date.now() }, context);
				failed.delete(thing);
			} catch (error) {
				// Once per account until it works again: the last limits stay, with their age.
				if (context.abortSignal?.aborted === true || failed.has(thing)) continue;
				failed.add(thing);
				reportError("limits: an account's limits could not be read", error, context);
			}
		}
	};
	const effect = async (_harness: unknown, context: Context) => {
		const signal = context.abortSignal;
		let looking = false;
		const tick = async () => {
			if (looking || signal?.aborted === true) return;
			looking = true;
			await look(context).catch((error: unknown) => {
				if (signal?.aborted !== true) reportError("limits: looking for limits", error, context);
			});
			looking = false;
		};
		// Not awaited: the agent's work never waits for this.
		void tick();
		const timer = setInterval(tick, LOOK_MS);
		timer.unref();
		signal?.addEventListener("abort", () => clearInterval(timer), { once: true });
	};
	const part: Harness.InterfaceHarness["part"] = (things) => {
		// Held as the interface named above.
		held = things as unknown as typeof held;
		return { effect };
	};
	self.contribute(InterfaceParts, [{ interface: MODEL_PROVIDER, part }]);
});
