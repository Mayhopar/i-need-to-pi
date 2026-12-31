// What the page tests of the board share: a session with a scripted model, and a choice made in an open picker.

import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type OpenedPage, testModelProvider } from "@earendil-works/pi-roam/v1/testing";

/** A session named `name` in Pi, whose model answers `answer`. */
export async function makeSession(page: OpenedPage, name: string, answer: string): Promise<WorkspaceId> {
	const { host } = page.server;
	const pi = await host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(page.server, { workspace: pi, by: page.as, script: [answer] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const made = { workspace: pi, name, input: { model }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
	}, context);
}

/** Picks `label` in the open picker; `opened` runs before. */
export async function pick({ browser }: OpenedPage, label: string, opened?: () => Promise<void>): Promise<void> {
	const option = `[...document.querySelectorAll('[role="option"]')].find((o) => o.checkVisibility() && o.textContent === ${JSON.stringify(label)})`;
	await browser.wait(`${option} !== undefined`);
	await browser.evaluate(`${option}.setAttribute("data-test-option", ${JSON.stringify(label)})`);
	await browser.settled(`[data-test-option="${label}"]`);
	await opened?.();
	await browser.click(`[data-test-option="${label}"]`);
	// Closed: gone, or kept hidden.
	await browser.wait(`[...document.querySelectorAll('[role="option"]')].every((o) => !o.checkVisibility())`);
}
