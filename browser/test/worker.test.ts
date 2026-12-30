// The agents' tools, called from a script by an agent on a scripted model, through the session's worker and the server.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { awaitWithContext, BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import { givePlaywright, localServer, ROOT as root, serverErrors } from "./kit.ts";

/** An agent on a scripted model, in a session of the owner's that works in a folder on this computer. */
async function agent(server: TestServer) {
	const machine = await server.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return ids.thing(await until(device.thing, (id) => id !== "", within("This device", ctx)), ThisDevice);
	}, context);
	return testHarness(server, { plugins: [root], location: { machine, folder: ids.folder(server.home) } }, context);
}

it("runs browser tools through code mode, shows the conversation's pane and returns a JPEG to the agent", async () => {
	const server = await testServer({ ...localServer, plugins: [root, TEST_MODEL_PROVIDER] }, context);
	try {
		await givePlaywright(join(server.dataDir, "forktheseguys.browser"));
		const harness = await agent(server);
		try {
			await harness.host.root(async (ctx) => {
				const shown = Promise.withResolvers<unknown>();
				await (await ctx.get(Shows, {})).shownPart.on(({ value }) => shown.resolve(value), ctx);
				const code = `
					await tools.forktheseguys__browser__tools__navigate({url: "about:blank"});
					await tools.forktheseguys__browser__tools__evaluate({script: 'document.body.innerHTML = "<input id=name>"'});
					await tools.forktheseguys__browser__tools__fill({selector: "#name", text: "Pi"});
					const {active} = await tools.forktheseguys__browser__tools__tabs({});
					await tools.forktheseguys__browser__tools__new({});
					await tools.forktheseguys__browser__tools__select({tab: active});
					const value = await tools.forktheseguys__browser__tools__evaluate({
						script: 'Promise.resolve(document.querySelector("#name").value)'
					});
					const shot = await tools.forktheseguys__browser__tools__screenshot({});
					image(shot);
					return {value, type: shot.type, mime: shot.mimeType, prefix: shot.data.slice(0,4)};
				`;
				harness.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
					fauxAssistantMessage([fauxText("ok")]),
				]);
				assert.equal((await harness.ask("Fill in the name and show the result", context)).status, "done");
				const result = harness.results().find((entry) => entry.tool === "codemode");
				assert.ok(result);
				assert.equal(result.isError, false, result.text);
				assert.deepEqual(JSON.parse(result.text.slice(result.text.indexOf("{"))), {
					value: "Pi",
					type: "image",
					mime: "image/jpeg",
					prefix: "/9j/",
				});
				assert.deepEqual(await awaitWithContext(shown.promise, within("Browser pane", ctx)), {
					part: "forktheseguys.browser.pane",
					value: ROOT_CONVERSATION,
				});
			}, context);
			assert.deepEqual([harness.errors, serverErrors(server)], [[], []]);
		} finally {
			await harness.close(context);
		}
	} finally {
		await server.close(context);
	}
});

describe("without Chromium", () => {
	let server: TestServer;
	let harness: TestHarness;
	before(async () => {
		server = await testServer({ ...localServer, plugins: [root, TEST_MODEL_PROVIDER] }, context);
		harness = await agent(server);
	});
	after(async () => {
		await harness?.close(context);
		await server?.close(context);
	});

	/** What a script of the agent's gets. */
	async function ran(code: string) {
		harness.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await harness.ask("Go", context)).status, "done");
		const result = harness.results().at(-1);
		assert.ok(result);
		return result;
	}

	it("tells an agent to ask for the install", async () => {
		await harness.host.root(async (ctx) => {
			const shown = Promise.withResolvers<unknown>();
			await (await ctx.get(Shows, {})).shownPart.on(({ value }) => shown.resolve(value), ctx);
			const result = await ran('await tools.forktheseguys__browser__tools__navigate({url: "http://localhost:1/"});');
			assert.equal(result.isError, true);
			assert.match(result.text, /Ask the person to press Install in the Browser panel/);
			assert.deepEqual(await awaitWithContext(shown.promise, within("Browser pane", ctx)), {
				part: "forktheseguys.browser.pane",
				value: ROOT_CONVERSATION,
			});
		}, context);
		assert.deepEqual([harness.errors, serverErrors(server)], [[], []]);
	});

	it("tells an agent how to start a project without waiting forever", async () => {
		// Longer ones are left out of what `api()` answers, so this also fails when they grow.
		const { text } = await ran('return await api("forktheseguys__browser__tools");');
		assert.match(text, /start its server, then open its http address/);
		assert.match(text, /files can't be opened/);
		assert.match(text, /never start it with plain `bash`/);
		assert.match(text, /`pi__terminals__tools__open` with `match` on its ready line/);
		assert.match(text, /or the background, output to a file/);
	});
});
