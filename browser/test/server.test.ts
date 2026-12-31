// What the panel and the agents are told while there is no page: a refused chat, and no Chromium. On a real server, over
// links signed in as the owner, a guest and the session's own worker.

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, ROOT_CONVERSATION, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Browser } from "../own.ts";
import type { Command, Reply } from "../protocol.ts";
import { localServer, ROOT, serverErrors } from "./kit.ts";

describe("the browser on a server", () => {
	let server: TestServer;
	let user: Awaited<ReturnType<typeof owner>>;
	let project: WorkspaceId;

	before(async () => {
		server = await testServer({ ...localServer, plugins: [ROOT] }, context);
		user = await owner(server, context);
		project = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { folder: server.home };
			const workspace = await things.pi({}, ctx);
			return (await makeWorkspace(things, Project, { workspace, name: "Web", input, by: by() }, ctx)).workspace;
		}, context);
	});
	after(() => server?.close(context));

	const by = () => ({ kind: "person", person: user.person }) as const;

	const chat = (shared = false) =>
		server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const made = { workspace: project, name: "Chat", input: { shared }, by: by() };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace);
		}, context);

	/** Runs a command as `principal`'s page or worker does. */
	async function run(principal: PiRoamPrincipal, session: SessionId, command: Command): Promise<Reply> {
		const client = await server.client(principal, context);
		return client.root(async (ctx) => {
			const browser = await ctx.get(Browser, { session });
			return JSON.parse(await browser.run({ conversation: ROOT_CONVERSATION, command }, ctx));
		}, context);
	}

	/** What `principal` can read of the refusal of `command`. */
	async function refusal(principal: PiRoamPrincipal, session: SessionId, command: Command) {
		try {
			await run(principal, session, command);
		} catch (error) {
			assert(error instanceof Error && isChordError(error));
			return JSON.stringify([error.message, error]);
		}
		assert.fail(`Not refused: ${command.action}`);
	}

	/** Has the chat work in no folder. */
	async function leaveFolder(session: SessionId) {
		await server.host.root(
			async (ctx) => {
				const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(user) });
				const thing = access.answer.value?.agentThing;
				assert(thing);
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
				const { moveLocation } = withTicks(agent, "configure")!;
				await moveLocation({ location: null }, ctx);
				await moveLocation({ conversation: ROOT_CONVERSATION, location: null }, ctx);
			},
			context,
			{ principal: user },
		);
	}

	it("tells the owner why a chat is refused, and an agent only that it is", async () => {
		const nowhere = await chat();
		await leaveFolder(nowhere);
		assert.deepEqual(await run(user, nowhere, { action: "state" }), { refused: "folder" });

		const shared = await chat();
		assert.deepEqual(await run(user, shared, { action: "state" }), { installation: { kind: "missing" } });
		const guest = await person(server, { name: "Guest", in: [shared] }, context);
		assert.deepEqual(await run(user, shared, { action: "state" }), { refused: "shared" });
		assert.deepEqual(await run(guest, shared, { action: "state" }), { refused: "access" });

		const told = new Set<string>();
		for (const session of [nowhere, shared]) {
			const agent = { kind: "worker", session } as const;
			for (const action of ["state", "tabs", "read"] as const) told.add(await refusal(agent, session, { action }));
			for (const action of ["tabs", "takeover", "install"] as const)
				told.add(await refusal(user, session, { action }));
		}
		// The same words for every reason, so none can be told from them.
		assert.equal(told.size, 1, [...told].join("\n"));
		assert.match([...told][0], /owner-only session/);
	});

	it("says Chromium is missing without loading Playwright", async () => {
		const session = await chat();
		const agent = { kind: "worker", session } as const;
		const missing = { installation: { kind: "missing" } };
		assert.deepEqual(await run(user, session, { action: "state" }), missing);
		assert.deepEqual(await run(user, session, { action: "navigate", url: "http://localhost:1/" }), missing);
		assert.deepEqual(await run(agent, session, { action: "tabs" }), missing);
		await assert.rejects(run(agent, session, { action: "install" }), /Only the owner/);
		// Nothing was fetched or made either: that takes the owner's press.
		assert.deepEqual(await readdir(join(server.dataDir, "forktheseguys.browser")).catch(() => []), []);
		const loaded = Object.keys(createRequire(import.meta.url).cache);
		assert.deepEqual(
			loaded.filter((file) => file.includes("playwright")),
			[],
		);
		assert.deepEqual(serverErrors(server), []);
	});
});
