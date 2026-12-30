// The test account on the server: signed in with OAuth, no models, the same token for every request.

import { constant, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelsRefreshedAt,
	type ProviderTypeId,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { accountPlugin, ClaudeAccount } from "./contract.ts";

/** The account's models as rows, for its `models` list: none. */
const NoModels = accountPlugin.local("model-rows", { version: 1, params: {}, members: { rows: ModelRows } });

const refuse = async () => {
	throw invalid("args", "test.claude-account: nothing to change");
};

export default defineFacet((host) => {
	host.serve(NoModels, (_params, object) => ({ rows: modelRows(object, constant<ModelInfo[]>([])) }));
	thingServer(host, ClaudeAccount, {
		implement: ({ self: object }) => ({
			info: constant({
				providerType: "anthropic" as ProviderTypeId,
				providerName: "Anthropic",
				method: "oauth" as const,
				status: "signedIn" as const,
				catalog: { kind: "listed" as const },
			}),
			models: object.list("models", object.get(NoModels, {}).rows).value,
			authorize: async () => ({ auth: { apiKey: "test-token" } }),
			signInAgain: refuse,
			modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
			refreshModels: refuse,
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: refuse,
		}),
	});
});
