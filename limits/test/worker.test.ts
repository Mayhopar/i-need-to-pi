// The worker on Pi Roam's real server (its test server) with a signed-in Claude account of a test plugin: it holds the
// account through the running Pi's own `ModelProvider`, whatever its version. Claude's answers are made here; no
// request leaves the machine. Needs Pi Roam installed and its Node; skipped without them.
//
//   node --import @earendil-works/pi-roam/v1/testing/register --test limits/test/worker.test.ts

import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Account } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** How long the account may take to arrive. */
const WAIT_MS = 10_000;

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
	import("../own.ts"),
	import("./provider/contract.ts"),
]).catch(() => null);

const skip = kit === null ? "Pi Roam and its Node are needed" : false;

it("an account's limits reach an owner", { skip }, async (test) => {
	const [v1, testing, server, own, provider] = kit!;
	const context = v1.BACKGROUND_CONTEXT;

	// Claude's two answers; anything else on https is refused, and Pi's own requests go through.
	const asked: { readonly url: string; readonly authorization: string | null }[] = [];
	const answers: Readonly<Record<string, unknown>> = {
		"https://api.anthropic.com/api/oauth/usage": { five_hour: { utilization: 41.6, resets_at: null } },
		"https://api.anthropic.com/api/oauth/profile": { account: { email: "a@b.c", has_claude_max: true } },
	};
	const real = globalThis.fetch;
	test.mock.method(globalThis, "fetch", async (...args: Parameters<typeof fetch>) => {
		const request = args[0] instanceof Request ? args[0] : undefined;
		const url = request?.url ?? String(args[0]);
		if (!url.startsWith("https://")) return real(...args);
		asked.push({ url, authorization: new Headers(args[1]?.headers ?? request?.headers).get("authorization") });
		const answer = answers[url];
		return answer === undefined ? new Response(null, { status: 404 }) : Response.json(answer);
	});

	// Copied out of this plugin's folder: Pi takes no plugin inside another's.
	const folder = await realpath(await mkdtemp(join(tmpdir(), "limits-test-")));
	let t: Awaited<ReturnType<typeof testing.testServer>> | undefined;
	let h: Awaited<ReturnType<typeof testing.testHarness>> | undefined;
	try {
		const account = join(folder, "provider");
		await cp(join(ROOT, "test/provider"), account, { recursive: true });
		t = await testing.testServer({ plugins: [ROOT, account, testing.TEST_MODEL_PROVIDER] }, context);

		// Before the worker starts: it looks for accounts then, and next a minute later.
		const who = await testing.owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const things = await ctx.get(server.Things, {});
			const made = await server.makeThing(
				things,
				provider.ClaudeAccount,
				{
					workspace: await things.pi({}, ctx),
					name: "Claude",
					input: {},
					by: { kind: "person", person: who.person },
				},
				ctx,
			);
			return made.thing;
		}, context);
		h = await testing.testHarness(t, { plugins: [ROOT, account] }, context);

		const client = await t.client(who, context);
		const accounts = await client.root(async (ctx) => {
			const limits = await ctx.get(own.Limits, {});
			const signal = AbortSignal.timeout(WAIT_MS);
			let last: readonly Account[] | undefined;
			await v1
				.until(
					limits.accounts,
					(now) => {
						last = now;
						return now !== undefined && now.length > 0;
					},
					v1.withAbortSignal(signal, ctx),
				)
				.catch((error: unknown) => {
					// Nothing came in time: what the owner sees then is what the test compares.
					if (!signal.aborted) throw error;
				});
			return last;
		}, context);

		assert.deepEqual(
			accounts?.map(({ at, ...rest }) => ({ ...rest, at: typeof at })),
			[
				{
					provider: thing,
					type: "anthropic",
					email: "a@b.c",
					plan: "Max",
					limits: [{ label: "Session (5h)", used: 42, resetsAt: null }],
					at: "number",
				},
			],
		);
		assert.deepEqual(
			asked.toSorted((a, b) => a.url.localeCompare(b.url)),
			Object.keys(answers)
				.toSorted((a, b) => a.localeCompare(b))
				.map((url) => ({ url, authorization: "Bearer test-token" })),
		);
		assert.deepEqual(h.errors, []);
	} finally {
		try {
			await h?.close(context);
		} finally {
			try {
				await t?.close(context);
			} finally {
				await rm(folder, { recursive: true, force: true });
			}
		}
	}
});
