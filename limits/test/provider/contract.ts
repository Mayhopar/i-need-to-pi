// A model provider for the test of Limits' worker: a Claude subscription that is signed in, as Pi's own Anthropic
// kind shows one. Built on the running Pi's `ModelProvider`, so it is of the version that Pi serves.

import { editor, obj, plugin } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";

/** The maker of the test account's names. */
export const accountPlugin = plugin("test.claude-account");

/** The test account's kind. */
export const ClaudeAccount = accountPlugin.thing("account", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});
