// The designs' files on Pi Roam's test server: listed, made, read, followed and saved, for a person who may use the machine.

import assert from "node:assert/strict";
import { mkdir, readFile, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { editOf } from "../edit.ts";
import { kit, SKIP, world } from "./world.ts";

const own = kit === null ? undefined : await import("../own.ts");

describe("designs as files", { skip: SKIP }, () => {
	const [v1, testing, , server, sessions] = kit!;
	const { Design, Designs, DESIGN_BYTES_MAX, EDITOR_PATH } = own!;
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
			held.designs,
			(all) => JSON.stringify(all?.map((each) => each.file)) === JSON.stringify(names),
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
			await held.piece({ first: true, text: "left over from a save that never came" }, ctx);
			for (let n = 0; n < 30; n++) await held.piece({ first: n === 0, text: piece }, ctx);
			const saved = await held.save({ at, start: 1, end: 1, text: "end" }, ctx);
			assert.ok(saved.kind === "saved");
			assert.equal(await readFile(file("c.html"), "utf8"), `<${piece.repeat(30)}end>`);

			for (let n = 0; n < 60; n++) await held.piece({ first: n === 0, text: piece }, ctx);
			assert.deepEqual(await held.save({ at: saved.at, start: 0, end: 0, text: "" }, ctx), { kind: "too-large" });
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
		assert.match(policy, /frame-ancestors 'self'/);
		assert.ok(!/connect-src|form-action (?!'none')/.test(policy));
		assert.deepEqual(w.t.errors, []);
	});
});
