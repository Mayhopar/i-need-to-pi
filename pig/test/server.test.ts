// The designs' files on Pi Roam's test server: listed, made, read, followed and saved, for a person who may use the machine.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { editOf, piecesOf } from "../edit.ts";
import { kit, SKIP, world } from "./world.ts";

const own = kit === null ? undefined : await import("../own.ts");
const files = kit === null ? undefined : await import("../design-files.ts");
const machines = kit === null ? undefined : await import("@earendil-works/pi-roam/v1/server/environments");

describe("designs as files", { skip: SKIP }, () => {
	const [v1, testing, , server, sessions] = kit!;
	const { Design, Designs, DESIGN_BYTES_MAX, EDITOR_PATH, PIECE_MAX } = own!;
	const { DesignFile, Turns } = files!;
	const environmentsServer = machines!;
	type Ctx = Parameters<Parameters<Awaited<ReturnType<typeof world>>["t"]["host"]["root"]>[0]>[0];
	type Person = Awaited<ReturnType<typeof testing.owner>>;
	let w: Awaited<ReturnType<typeof world>>;
	let who: Person;
	let session: import("@earendil-works/pi-roam/v1").SessionId;
	let panes = 0;

	const as = <T>(principal: unknown, run: (ctx: Ctx) => Promise<T>) =>
		w.t.host.root(run, w.context, { principal: principal as Person });
	const file = (name: string) => join(w.folder, "designs", name);
	const list = (ctx: Ctx) => ctx.get(Designs, { session, ...w.at });
	const design = (ctx: Ctx, name: string) => ctx.get(Design, { session, ...w.at, file: name, pane: `p${panes++}` });
	const listed = (ctx: Ctx, held: Awaited<ReturnType<typeof list>>, names: readonly string[]) =>
		v1.until(
			held.found,
			(found) =>
				found?.kind === "designs" &&
				JSON.stringify(found.designs.map(({ file }) => file)) === JSON.stringify(names),
			testing.within(names.join(", ") || "no designs", ctx),
		);

	before(async () => {
		w = await world();
		who = await testing.owner(w.t, w.context);
		session = await as(who, async (ctx) => {
			const things = await ctx.get(server.Things, {});
			const made = await server.makeWorkspace(
				things,
				sessions.SessionWorkspace,
				{
					workspace: await things.pi({}, ctx),
					name: "Designs",
					by: { kind: "person", person: who.person },
					input: { model: null, location: { kind: "folder", location: w.at } },
				},
				ctx,
			);
			return v1.sessionOf(made.workspace);
		});
	});
	after(() => w?.close());

	it("lists the folder as it is, the last changed first", async () => {
		await as(who, async (ctx) => {
			const held = await list(ctx);
			await listed(ctx, held, []);
			await mkdir(join(w.folder, "designs"));
			await writeFile(file("one.html"), "");
			await listed(ctx, held, ["one.html"]);
			await writeFile(file("two.html"), "");
			await utimes(file("one.html"), new Date(1000), new Date(1000));
			// No designs: another type, a hidden file, a folder, a link.
			await writeFile(file("notes.md"), "");
			await writeFile(file(".hidden.html"), "");
			if (process.platform !== "win32") await writeFile(file("back\\slash.html"), "");
			await mkdir(file("folder.html"));
			await writeFile(join(w.folder, "outside.html"), "secret");
			await symlink(join(w.folder, "outside.html"), file("link.html"));
			await listed(ctx, held, ["two.html", "one.html"]);
			await rename(file("two.html"), file("three.html"));
			await listed(ctx, held, ["three.html", "one.html"]);
			await rm(join(w.folder, "designs"), { recursive: true });
			await listed(ctx, held, []);
		});
	});

	it("makes a design, and its folder with the first", async () => {
		await as(who, async (ctx) => {
			const held = await list(ctx);
			assert.deepEqual(await held.make({ name: " Pricing page " }, ctx), { file: "Pricing page.html" });
			assert.match(await readFile(file("Pricing page.html"), "utf8"), /^<div title="Board" style="[^"]+"><\/div>$/);
			await listed(ctx, held, ["Pricing page.html"]);
			for (const taken of ["Pricing page", "pricing PAGE", "Pricing page.html"])
				await assert.rejects(held.make({ name: taken }, ctx), /already/);
			for (const bad of ["../out", "a/b", " ", ".x"])
				await testing.refused(held.make({ name: bad }, ctx), "invalid");
		});
	});

	it("reads and saves a design, and tells of someone else's change", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("a.html"), "one two three");
		await as(who, async (ctx) => {
			const held = await design(ctx, "a.html");
			const first = await held.load({}, ctx);
			assert.ok(first.kind === "text");
			assert.equal(first.text, "one two three");
			assert.equal(held.at.value, first.at);

			const saved = await held.save({ at: first.at, ...editOf("one two three", "one 2 three") }, ctx);
			assert.ok(saved.kind === "saved" && saved.at > first.at);
			assert.equal(await readFile(file("a.html"), "utf8"), "one 2 three");

			// The agent writes: the panel is told, also where its save comes before that.
			await writeFile(file("a.html"), "agent");
			assert.deepEqual(await held.save({ at: saved.at, ...editOf("one 2 three", "mine") }, ctx), {
				kind: "changed",
			});
			assert.equal(await readFile(file("a.html"), "utf8"), "agent");
			await v1.until(held.at, (at) => at !== undefined && at > saved.at, testing.within("the agent's change", ctx));
			const now = await held.load({}, ctx);
			assert.ok(now.kind === "text" && now.text === "agent" && now.at > saved.at);

			await writeFile(file("a.html"), "agent again");
			await v1.until(held.at, (at) => at !== undefined && at > now.at, testing.within("the next change", ctx));
		});
	});

	it("says when a design is gone, and writes it anew", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("b.html"), "b");
		await as(who, async (ctx) => {
			const held = await design(ctx, "b.html");
			const first = await held.load({}, ctx);
			await rm(join(w.folder, "designs"), { recursive: true });
			await v1.until(held.at, (at) => at !== undefined && at > first.at, testing.within("the file gone", ctx));
			const gone = await held.load({}, ctx);
			assert.equal(gone.kind, "gone");
			assert.equal((await held.save({ at: gone.at, ...editOf("", "back") }, ctx)).kind, "saved");
			assert.equal(await readFile(file("b.html"), "utf8"), "back");
		});
	});

	it("takes a large change in pieces, and refuses one too large", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("c.html"), "<>");
		await as(who, async (ctx) => {
			const held = await design(ctx, "c.html");
			const { at } = await held.load({}, ctx);
			const piece = "😀".repeat(50_000);
			await held.piece({ upload: "left over", text: "of a save that never came" }, ctx);
			for (let n = 0; n < 30; n++) await held.piece({ upload: "one", text: piece }, ctx);
			const saved = await held.save(
				{ at, start: 1, end: 1, text: "end", pieces: { upload: "one", count: 30 } },
				ctx,
			);
			assert.ok(saved.kind === "saved");
			assert.equal(await readFile(file("c.html"), "utf8"), `<${piece.repeat(30)}end>`);

			for (let n = 0; n < 60; n++) await held.piece({ upload: "two", text: piece }, ctx);
			assert.deepEqual(
				await held.save({ at: saved.at, start: 0, end: 0, text: "", pieces: { upload: "two", count: 60 } }, ctx),
				{ kind: "too-large" },
			);
			assert.equal((await stat(file("c.html"))).size, 30 * 200_000 + 5);
			await writeFile(file("c.html"), "a".repeat(DESIGN_BYTES_MAX + 1));
			await v1.until(held.at, (now) => now !== undefined && now > saved.at, testing.within("a large file", ctx));
			// Such a file may be read half written first: only the number of the load itself is sure to be the file's.
			let large = await held.load({}, ctx);
			while (large.kind !== "too-large") large = await held.load({}, ctx);
			const wrong = async (): Promise<unknown> => held.save({ at: large.at, start: 5, end: 2, text: "" }, ctx);
			await testing.refused(wrong(), "invalid");
		});
	});

	it("never mixes the pieces of one save into another", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("e.html"), "e");
		await as(who, async (ctx) => {
			const held = await design(ctx, "e.html");
			const { at } = await held.load({}, ctx);
			await held.piece({ upload: "one", text: "half" }, ctx);
			// The panel's frame was loaded anew before the rest came: a small change next.
			const small = await held.save({ at, start: 0, end: 1, text: "small" }, ctx);
			assert.ok(small.kind === "saved");
			assert.equal(await readFile(file("e.html"), "utf8"), "small");
			const rest = async (): Promise<unknown> =>
				held.save({ at: small.at, start: 0, end: 0, text: "", pieces: { upload: "one", count: 2 } }, ctx);
			await testing.refused(rest(), "invalid");
			// The same upload, one piece short.
			await held.piece({ upload: "one", text: "half" }, ctx);
			await testing.refused(rest(), "invalid");
			assert.equal(await readFile(file("e.html"), "utf8"), "small");
		});
	});

	it("writes one whole version when two panels save at once, and tells the other", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		const mine = "<!--a-->".repeat(400_000);
		const other = "<!--b-->".repeat(380_000);
		await as(who, async (ctx) => {
			for (let round = 0; round < 6; round++) {
				await writeFile(file("f.html"), "f");
				const panels = [await design(ctx, "f.html"), await design(ctx, "f.html")] as const;
				const texts = [mine, other] as const;
				const saves = await Promise.all(
					panels.map(async (held, index) => {
						const { at } = await held.load({}, ctx);
						const pieces = piecesOf(texts[index]!, PIECE_MAX);
						for (const text of pieces) await held.piece({ upload: "x", text }, ctx);
						return held.save(
							{ at, start: 0, end: 1, text: "", pieces: { upload: "x", count: pieces.length } },
							ctx,
						);
					}),
				);
				assert.deepEqual(saves.map(({ kind }) => kind).sort(), ["changed", "saved"]);
				const written = await readFile(file("f.html"), "utf8");
				assert.ok(written === texts[saves.findIndex(({ kind }) => kind === "saved")], "a mixture");
			}
			// Nothing of the writing is left in the folder.
			assert.deepEqual(
				(await readdir(join(w.folder, "designs"))).filter((name) => name.startsWith(".")),
				[],
			);
		});
	});

	it("never makes a design over one that is there, however its name is written", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("caf\u00e9.html"), "mine");
		await as(who, async (ctx) => {
			const held = await list(ctx);
			await assert.rejects(held.make({ name: "cafe\u0301" }, ctx), /already/);
			assert.equal(await readFile(file("caf\u00e9.html"), "utf8"), "mine");
			const both = await Promise.allSettled([held.make({ name: "New" }, ctx), held.make({ name: "new" }, ctx)]);
			assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		});
	});

	it("reads a file only once it is written, and tells two large ones apart", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("g.html"), "whole");
		await as(who, async (ctx) => {
			const held = await design(ctx, "g.html");
			await held.load({}, ctx);
			// An agent's write as it happens: the file emptied, then filled.
			await writeFile(file("g.html"), "");
			const reading = held.load({}, ctx);
			setTimeout(() => void writeFile(file("g.html"), "whole again"), 10);
			const read = await reading;
			assert.ok(read.kind === "text" && read.text === "whole again");

			await writeFile(file("g.html"), "a".repeat(DESIGN_BYTES_MAX + 1));
			const first = await held.load({}, ctx);
			await writeFile(file("g.html"), "b".repeat(DESIGN_BYTES_MAX + 2));
			const second = await held.load({}, ctx);
			assert.deepEqual([first.kind, second.kind], ["too-large", "too-large"]);
			assert.ok(second.at > first.at);
		});
	});

	it("sees at a glance whether a file changed", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("i.html"), "i");
		await as(who, async (ctx) => {
			const things = await ctx.get(server.Things, {});
			const keep = await w.t.host.registry(environmentsServer.MachineConnections, ctx);
			const env = async () =>
				(await environmentsServer.reachMachine(things, keep.value, session, w.at.machine, ctx))!.env;
			const one = new DesignFile(env, { ...w.at, file: "i.html" }, new Turns());
			const first = await one.load(ctx);
			assert.equal((await one.glance(ctx)).at, first.at);
			await writeFile(file("i.html"), "other");
			const next = await one.glance(ctx);
			assert.ok(next.kind === "text" && next.text === "other" && next.at > first.at);
			await rm(file("i.html"));
			assert.equal((await one.glance(ctx)).kind, "gone");
		});
	});

	it("goes through no link in the place of the folder", async () => {
		await rm(join(w.folder, "designs"), { recursive: true, force: true });
		await mkdir(join(w.folder, "elsewhere"), { recursive: true });
		await writeFile(join(w.folder, "elsewhere/h.html"), "secret");
		await symlink(join(w.folder, "elsewhere"), join(w.folder, "designs"));
		try {
			await as(who, async (ctx) => {
				const held = await list(ctx);
				await v1.until(held.found, (found) => found?.kind === "linked", testing.within("the link seen", ctx));
				await testing.refused(held.make({ name: "x" }, ctx), "invalid");
				const linked = await design(ctx, "h.html");
				const { kind, at } = await linked.load({}, ctx);
				assert.equal(kind, "gone");
				await testing.refused(linked.save({ at, start: 0, end: 0, text: "x" }, ctx), "invalid");
			});
			assert.deepEqual(await readdir(join(w.folder, "elsewhere")), ["h.html"]);
		} finally {
			await rm(join(w.folder, "designs"));
		}
	});

	it("opens no link, folder or path", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(join(w.folder, "outside.html"), "secret");
		await rm(file("link.html"), { force: true });
		await symlink(join(w.folder, "outside.html"), file("link.html"));
		await as(who, async (ctx) => {
			const held = await design(ctx, "link.html");
			const link = await held.load({}, ctx);
			assert.equal(link.kind, "gone");
			await testing.refused(held.save({ at: link.at, ...editOf("", "x") }, ctx), "invalid");
			assert.equal(await readFile(join(w.folder, "outside.html"), "utf8"), "secret");
			for (const bad of ["../outside.html", "a/b.html", "x.md", ".x.html"])
				await assert.rejects(design(ctx, bad), bad);
		});
	});

	it("is for people who may use the machine", async () => {
		await mkdir(join(w.folder, "designs"), { recursive: true });
		await writeFile(file("d.html"), "d");
		const reader = await testing.person(w.t, { name: "Reader", in: [session], role: "viewer" }, w.context);
		const stranger = await testing.person(w.t, { name: "Stranger", in: [] }, w.context);
		for (const other of [reader, stranger, { kind: "worker", session }]) {
			await testing.refused(as(other, async (ctx) => (await list(ctx)).make({ name: "No" }, ctx)));
			await testing.refused(as(other, async (ctx) => (await design(ctx, "d.html")).load({}, ctx)));
		}
	});

	it("serves plain as a page of its own, which only Pi's may frame", async () => {
		const answer = await fetch(`http://127.0.0.1:${w.t.port}${EDITOR_PATH}`);
		const html = await answer.text();
		assert.equal(answer.status, 200);
		assert.match(html, /mountEditor/);
		assert.ok(!html.includes('id="example"'));
		const policy = answer.headers.get("content-security-policy") ?? "";
		assert.match(policy, /default-src 'none'/);
		assert.match(policy, /script-src 'sha256-[A-Za-z0-9+/=]+'(;|$)/);
		// The hash is of the script as the browser reads it, which turns the line ends git gives a file on Windows into its own.
		const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
		assert.ok(policy.includes(createHash("sha256").update(script.replace(/\r\n?/g, "\n")).digest("base64")));
		assert.ok(!html.includes("\r"));
		assert.match(policy, /frame-ancestors 'self'/);
		assert.ok(!/connect-src|form-action (?!'none')/.test(policy));
		assert.deepEqual(w.t.errors, []);
	});
});
