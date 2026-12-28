// Talk on Pi Roam's real server: two people, each device with a store of its own and the page's own code (line.ts), over
// links signed in as them. Needs Pi Roam and its Node; skipped without them.
//
//   node --import @earendil-works/pi-roam/v1/testing/register --test talk/test/e2e.test.ts

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { cardOf, deviceId, type Keys, newKeys, signed, toText } from "../crypto.ts";
import { type Device, guestList, lettingIn } from "../devices.ts";
import { addCode, begin, type Helper, Line, markOwn, thisDevice, useCode, type Vault } from "../line.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("../own.ts"),
	import("../store.ts"),
]).catch(() => null);

/** A browser's keeping, in memory. */
function vault(): Vault & { readonly kept: Map<string, string> } {
	const kept = new Map<string, string>();
	let keys: Promise<Keys> | undefined;
	return {
		kept,
		keys: () => {
			keys ??= newKeys();
			return keys;
		},
		recall: async (name) => kept.get(name),
		remember: async (name, value) => {
			if (value === undefined) kept.delete(name);
			else kept.set(name, value);
		},
	};
}

describe("Talk on a server", { skip: kit === null ? "Pi Roam and its Node are needed" : false }, () => {
	const [v1, testing, server, sessions, own, stores] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	type Person = Awaited<ReturnType<typeof testing.owner>>;
	type Server = Awaited<ReturnType<typeof testing.testServer>>;
	type Call = Parameters<Parameters<Server["host"]["root"]>[0]>[0];
	let t: Server;
	const ends: (() => Promise<void>)[] = [];
	let oleg: Person;
	let errors: unknown[] = [];

	beforeEach(async () => {
		errors = [];
		t = await testing.testServer({ plugins: [ROOT, testing.TEST_MODEL_PROVIDER] }, context);
		oleg = await testing.owner(t, context);
	});
	afterEach(async () => {
		for (const end of ends.splice(0).reverse()) await end();
		await t?.close(context);
	});

	/** A link signed in as `who`, open until the test ends. */
	async function linked(who: Person): Promise<Call> {
		const client = await t.client(who, context);
		const opened = Promise.withResolvers<Call>();
		const end = Promise.withResolvers<void>();
		const done = client.root(async (ctx) => {
			opened.resolve(ctx);
			await end.promise;
		}, context);
		ends.push(async () => {
			end.resolve();
			await done.catch(() => {});
		});
		return opened.promise;
	}

	/** A device of `who`'s: its store and its link. */
	async function device(who: Person, name: string) {
		const ctx = await linked(who);
		const kept = vault();
		const contacts = await ctx.get(own.Contacts, {});
		const wire = {
			enter: (args: Parameters<typeof contacts.enter>[0]) => contacts.enter(args, ctx),
			let: (args: Parameters<typeof contacts.let>[0]) => contacts.let(args, ctx),
			takeOut: (args: Parameters<typeof contacts.takeOut>[0]) => contacts.takeOut(args, ctx),
			startOver: (args: Parameters<typeof contacts.startOver>[0]) => contacts.startOver(args, ctx),
		};
		const self = { vault: kept, wire, person: who.person as string, name };
		/** The conversation `thing` as this device has it. */
		const line = async (thing: ThingId, helper?: Helper) => {
			const talk = await ctx.get(own.Conversation, { thing });
			const states = [talk.about, talk.devices, talk.boxes, talk.last] as const;
			const made = new Line({
				...{ thing, me: who.person, name, vault: kept, helper },
				wire: {
					enter: (args) => talk.enter(args, ctx),
					let: (args) => talk.let(args, ctx),
					takeOut: (args) => talk.takeOut(args, ctx),
					refuse: (args) => talk.refuse(args, ctx),
					putKey: (args) => talk.putKey(args, ctx),
					putBoxes: (args) => talk.putBoxes(args, ctx),
					say: (args) => talk.say(args, ctx),
					page: (args) => talk.page(args, ctx),
					putPiece: (args) => talk.putPiece(args, ctx),
					getPiece: (args) => talk.getPiece(args, ctx),
				},
				onError: (error) => errors.push(error),
			});
			const see = () => {
				const [about, devices, boxes, last] = states.map((state) => state.value) as [
					typeof talk.about.value,
					typeof talk.devices.value,
					typeof talk.boxes.value,
					typeof talk.last.value,
				];
				if (about && devices && boxes && last !== undefined) made.see({ about, devices, boxes, last });
			};
			for (const state of states) (await state.watch(ctx)).start(async () => see());
			see();
			ends.push(async () => made.close());
			return made;
		};
		return { ctx, contacts, vault: kept, wire, self, line, who };
	}
	type Owned = Awaited<ReturnType<typeof device>>;

	/** Waits until `check` holds, saying what it waited for. */
	async function until(what: string, check: () => boolean): Promise<void> {
		const end = Date.now() + 15_000;
		while (!check()) {
			if (Date.now() > end) assert.fail(`waited for ${what}; errors: ${errors.map(String).join("; ")}`);
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}
	const texts = (line: Line) => line.state.messages.map(({ kind, text }) => (kind === "read" ? text : kind));
	const says = (line: Line, ...wanted: string[]) =>
		until(
			`${JSON.stringify(wanted)}, not ${JSON.stringify(line.state)}`,
			() => JSON.stringify(texts(line)) === JSON.stringify(wanted),
		);
	const stands = (line: Line, kind: Line["state"]["kind"]) =>
		until(`${kind}, not ${line.state.kind}`, () => line.state.kind === kind);

	/** Opens the link `url` as a newcomer named `name`, as the invite's page does. */
	async function joins(url: string, name: string): Promise<Person> {
		const secret = url.slice(url.search(/[#/][^#/]*$/) + 1);
		return t.host.root(async (ctx) => {
			const people = await ctx.get(server.People, {});
			const done = await people.redeemInvite({ link: secret, name }, ctx);
			assert.equal(done.kind, "made", JSON.stringify(done));
			return { kind: "person", person: (done as { person: PersonId }).person, name } as Person;
		}, context);
	}
	const pi = () => t.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
	const enters = async (who: Owned, thing: ThingId) => {
		const door = await who.ctx.get(own.ConversationKind.contract, { workspace: await pi(), thing });
		await v1.until(door.state, () => door.join !== undefined, testing.within("the door", who.ctx));
		await door.join!(who.ctx);
	};

	/** Oleg on his Mac and Kim on her laptop, invited by a link, both in the conversation. */
	async function together() {
		const mac = await device(oleg, "Chrome on Mac");
		const code = await begin(mac.self);
		const { thing, url } = await mac.contacts.add({ invite: "Kim" }, mac.ctx);
		const kim = await joins(url!, "Kim");
		const laptop = await device(kim, "Firefox on Linux");
		await enters(laptop, thing);
		const [his, hers] = [await mac.line(thing), await laptop.line(thing)];
		await stands(his, "ready");
		await stands(hers, "ready");
		return { mac, code, thing, kim, laptop, his, hers };
	}

	/** Everything the server keeps of Talk, as text. */
	const stored = async (thing: ThingId) =>
		t.host.root(async (ctx) => {
			const store = await ctx.get(stores.TalkStore, {});
			return JSON.stringify([
				await store.page({ thing }, ctx),
				await store.pair({ thing }, ctx),
				await store.listed({ list: guestList(thing) }, ctx),
			]);
		}, context);

	it("two people write to each other, and the server has none of it", async () => {
		const { mac, laptop, his, hers, thing } = await together();
		await hers.send("is the deploy up?");
		await his.send("yes, `five` minutes ago");
		await says(his, "is the deploy up?", "yes, `five` minutes ago");
		await says(hers, "is the deploy up?", "yes, `five` minutes ago");
		assert.deepEqual(
			his.state.messages.map(({ mine }) => mine),
			[false, true],
		);
		assert.match(his.state.digits!, /^(\d{5} ){4}\d{5}$/);
		assert.equal(his.state.digits, hers.state.digits);
		assert.doesNotMatch(await stored(thing), /deploy|minutes/);
		const row = (who: Owned) => who.contacts.rows.value?.find((each) => each.thing === thing);
		await until("both names", () => row(mac)?.name === "Kim" && row(laptop)?.name === oleg.name);
		assert.deepEqual([row(mac)!.host, row(laptop)!.host], [true, false]);
		await until("each here for the other", () => row(mac)!.here && row(laptop)!.here);
		// What one says, one has seen; the other has not until they say so.
		await until("unread for her alone", () => row(laptop)!.unread && !row(mac)!.unread);
		const talk = await laptop.ctx.get(own.Conversation, { thing });
		await talk.seen({ seq: 2 }, laptop.ctx);
		await until("read", () => !row(laptop)!.unread);
		assert.deepEqual(errors, []);
	});

	it("a contact added by name joins without a link, once", async () => {
		const mac = await device(oleg, "Mac");
		await begin(mac.self);
		const leo = await testing.person(t, { name: "Leo" }, context);
		const { thing, url } = await mac.contacts.add({ person: leo.person }, mac.ctx);
		assert.equal(url, undefined);
		const his = await mac.line(thing);
		await stands(his, "alone");
		const phone = await device(leo, "Phone");
		const theirs = await phone.line(thing);
		await stands(theirs, "ready");
		await theirs.send("hi");
		await says(his, "hi");
		await assert.rejects(mac.contacts.add({ person: leo.person }, mac.ctx), /already/);
		await assert.rejects(mac.contacts.add({ person: oleg.person }, mac.ctx), /you/);
		await assert.rejects(phone.contacts.add({ invite: "Eve" }, phone.ctx), /owner/);
	});

	it("lets nobody else in: not someone in a shared chat, not another owner, no session's worker", async () => {
		const { thing, his } = await together();
		await his.send("between us");
		const root = await pi();
		const leo = await testing.person(t, { name: "Leo", in: [root], role: "admin" }, context);
		const eve = await testing.person(t, { name: "Eve" }, context);
		for (const who of [leo, eve]) {
			const other = await device(who, "Other");
			await assert.rejects(other.ctx.get(own.Conversation, { thing }), /not your|forbidden/i);
			await v1.until(other.contacts.rows, (rows) => rows !== undefined, testing.within("rows", other.ctx));
			assert.deepEqual(other.contacts.rows.value, []);
			await assert.rejects(other.contacts.remove({ thing, chats: [] }, other.ctx), /not your/);
			await assert.rejects(other.contacts.link({ thing }, other.ctx), /not your/);
		}
		// Whoever has a role below Global gets nothing of the thing that comes down there, and no name of it.
		const chat = await session("Deploy fix");
		await role(chat, eve, "participant");
		const ticks = (caller: Parameters<typeof v1.partyKey>[0] | "eve") =>
			t.host.root(async (ctx) => {
				const things = await ctx.get(server.Things, {});
				const key = server.callerKey(
					caller === "eve" ? eve : ({ kind: "worker", session: v1.sessionOf(chat) } as never),
				);
				return things.answerOf({ workspace: chat, thing, callerKey: key }, ctx);
			}, context);
		assert.deepEqual((await ticks("eve"))?.ticks ?? [], []);
		assert.deepEqual((await ticks({ kind: "agent", session: v1.sessionOf(chat) }))?.ticks ?? [], []);
		const worker = await linked({ kind: "worker", session: v1.sessionOf(chat) } as never);
		await assert.rejects(worker.get(own.Contacts, {}), /people|forbidden/i);
		await assert.rejects(worker.get(own.Conversation, { thing }), /people|forbidden/i);
	});

	it("a new device of hers waits, reads nothing, and reads all once he lets it in", async () => {
		const { mac, kim, his, hers, thing } = await together();
		await hers.send("one");
		await says(his, "one");
		const phone = await device(kim, "Safari on iPhone");
		const third = await phone.line(thing);
		await stands(third, "asks");
		assert.deepEqual(third.state.messages, []);
		await assert.rejects(
			(await phone.ctx.get(own.Conversation, { thing })).say(
				{
					id: "x",
					n: 1,
					device: (await thisDevice(phone.vault, "x"))!.id,
					body: "b",
					signature: "s",
					pictures: [],
				},
				phone.ctx,
			),
			/not let in/,
		);
		await until("her phone asking", () => his.state.asking.length === 1);
		assert.equal(his.state.asking[0]!.name, "Safari on iPhone");
		await until("a mark for him", () => mac.contacts.rows.value?.[0]?.waiting === 1);
		// She can't let it in herself.
		const laptopCalls = await linked(kim);
		const asks = his.state.asking[0]!;
		await assert.rejects(
			(await laptopCalls.get(own.Conversation, { thing })).let(
				{ device: asks.id, by: asks.id, signature: "s" },
				laptopCalls,
			),
			/lets devices in|not let in/,
		);
		await his.allow(asks);
		await stands(third, "ready");
		await says(third, "one");
		await third.send("two");
		await says(hers, "one", "two");
		await says(his, "one", "two");
		assert.equal(hers.state.messages[1]!.mine, true);

		// Not them: it is told so, and asks no more.
		const stranger = await device(kim, "Curl");
		const fourth = await stranger.line(thing);
		await until("the stranger asking", () => his.state.asking.length === 1);
		await his.refuse(his.state.asking[0]!);
		await stands(fourth, "refused");
		assert.equal(his.state.asking.length, 0);

		// Taken out: what comes after is under a key it doesn't have.
		await his.takeOut(his.state.theirs.find(({ name }) => name === "Safari on iPhone")!);
		await stands(third, "out");
		await until("two devices fewer", () => his.state.theirs.length === 1);
		await his.send("three");
		await says(hers, "one", "two", "three");
		const [last] = hers.state.messages.slice(-1);
		const boxes = (await mac.ctx.get(own.Conversation, { thing })).boxes.value ?? [];
		const phoneId = (await thisDevice(phone.vault, "x"))!.id;
		assert.ok(!boxes.some(({ n, device: to }) => n === last!.n && to === phoneId));
	});

	it("his own new devices come in by one of his, or by the recovery code", async () => {
		const { mac, code, his, hers, thing } = await together();
		await hers.send("one");
		await says(his, "one");
		const rows = (who: Owned) => (who.contacts.own.value ?? []) as readonly Device[];
		const ask = async (who: Owned) => {
			const { keys: _keys, ...asked } = (await thisDevice(who.vault, who.self.name))!;
			await who.wire.enter({ device: asked });
			return asked.id;
		};
		const work = await device(oleg, "Work");
		const workId = await ask(work);
		const line = await work.line(thing);
		await stands(line, "asks");
		await until("it asking on the Mac", () => rows(mac).some(({ id }) => id === workId));
		const self = (await thisDevice(mac.vault, "Mac"))!;
		const asking = rows(mac).find(({ id }) => id === workId)!;
		await markOwn({ ...mac.self, keys: self.keys, by: self.id, device: asking, as: "let" });
		await stands(line, "ready");
		await says(line, "one");

		// By the code, with every other device away.
		his.close();
		line.close();
		const spare = await device(oleg, "Spare");
		await v1.until(spare.contacts.own, (all) => (all?.length ?? 0) >= 3, testing.within("his devices", spare.ctx));
		const wrong = {
			...spare.self,
			rows: rows(spare),
			code: code.replace(/^./, (first) => (first === "7" ? "8" : "7")),
		};
		assert.equal(await useCode(wrong), undefined);
		const helper = await useCode({ ...spare.self, rows: rows(spare), code: code.toLowerCase() });
		assert.ok(helper);
		const last = await spare.line(thing, helper);
		await stands(last, "ready");
		await says(last, "one");
		await last.send("from the spare");
		await says(hers, "one", "from the spare");
		// The code's keys are not kept: it reads on without them.
		const again = await spare.line(thing);
		await says(again, "one", "from the spare");

		// A new code ends the old one.
		const me = (await thisDevice(spare.vault, "Spare"))!;
		const old = rows(spare).find(({ kind }) => kind === "code")!;
		await addCode({ ...spare.self, keys: me.keys, by: me.id });
		await markOwn({ ...spare.self, keys: me.keys, by: me.id, device: old, as: "takeOut" });
		await until("the old code out", () =>
			rows(spare).some(({ id, takenOut }) => id === old.id && takenOut !== undefined),
		);
		const late = await device(oleg, "Late");
		await v1.until(late.contacts.own, (all) => (all?.length ?? 0) >= 5, testing.within("his devices", late.ctx));
		assert.equal(await useCode({ ...late.self, rows: rows(late), code }), undefined);
	});

	it("starting over loses his old messages, and she has to go along", async () => {
		const { his, hers, thing } = await together();
		await hers.send("old");
		await says(his, "old");
		his.close();
		const fresh = await device(oleg, "New Mac");
		await begin({ ...fresh.self, over: true });
		const again = await fresh.line(thing);
		await stands(hers, "changed");
		await hers.send("nobody gets this").catch(() => {});
		assert.equal(hers.state.sending[0]?.failed, true);
		await hers.again(hers.state.sending[0]!.id, true);
		await hers.accept();
		await stands(hers, "ready");
		await stands(again, "ready");
		await hers.send("new");
		await says(again, "locked", "new");
		await says(hers, "old", "new");
	});

	it("says what can't be checked, and writes to no key of a stranger's", async () => {
		const { mac, laptop, his, hers, thing } = await together();
		await hers.send("true");
		await says(his, "true");
		// Someone who can write in the server's store: a message under a name that is not theirs, a device let in by nobody.
		const stranger = await newKeys();
		const card = await cardOf(stranger);
		const id = await deviceId(card);
		const laptopId = (await thisDevice(laptop.vault, "x"))!.id;
		await t.host.root(async (ctx) => {
			const store = await ctx.get(stores.TalkStore, {});
			const forged = { thing, host: false, id: "f", n: 1, body: toText(new Uint8Array(40)), pictures: [] };
			await store.say({ ...forged, device: laptopId, signature: await signed(stranger, "x") }, ctx);
			const row = { ...card, id, name: "Firefox on Linux", kind: "browser", at: 0 } as const;
			const statement = lettingIn(guestList(thing), row);
			const letIn = { by: (await thisDevice(mac.vault, "x"))!.id, signature: await signed(stranger, statement) };
			await store.enter({ list: guestList(thing), row: { ...row, letIn } }, ctx);
		}, context);
		await says(his, "true", "unchecked");
		await says(hers, "true", "unchecked");
		await his.send("after");
		await says(hers, "true", "unchecked", "after");
		const boxes = (await mac.ctx.get(own.Conversation, { thing })).boxes.value ?? [];
		assert.ok(boxes.length > 0 && !boxes.some(({ device: to }) => to === id));
		assert.ok(!his.state.theirs.some((each) => each.id === id));
	});

	it("two devices making the first key at once end up with one", async () => {
		const mac = await device(oleg, "Mac");
		await begin(mac.self);
		for (let round = 0; round < 3; round++) {
			const leo = await testing.person(t, { name: `Leo ${round}` }, context);
			const { thing } = await mac.contacts.add({ person: leo.person }, mac.ctx);
			const phone = await device(leo, "Phone");
			const [his, theirs] = await Promise.all([mac.line(thing), phone.line(thing)]);
			await Promise.all([stands(his, "ready"), stands(theirs, "ready")]);
			await Promise.all([his.send("a"), theirs.send("b")]);
			await until("both messages on both sides", () =>
				[his, theirs].every((line) => [...texts(line)].sort().join() === "a,b"),
			);
		}
	});

	it("a picture goes there and back, and one too large doesn't", async () => {
		const { his, hers, thing } = await together();
		const bytes = new Uint8Array(9 * 1024 * 1024).map((_each, at) => (at * 31) % 256);
		const about = { type: "image/png", width: 1200, height: 800 };
		await hers.send("look", [{ ...about, bytes }]);
		await says(his, "look");
		const [message] = his.state.messages;
		assert.deepEqual(
			message!.pictures.map(({ id: _id, ...rest }) => rest),
			[about],
		);
		const back = await his.picture(message!, message!.pictures[0]!);
		assert.equal(Buffer.compare(back, bytes), 0);
		await assert.rejects(hers.send("", [{ ...about, bytes: new Uint8Array(11 * 1024 * 1024) }]), /too large/);
		const leo = await device(await testing.person(t, { name: "Leo" }, context), "Phone");
		await assert.rejects(leo.ctx.get(own.Conversation, { thing }), /not your|forbidden/i);
	});

	it("older messages come a page at a time, in their order", async () => {
		const { his, hers, thing, mac } = await together();
		for (let at = 1; at <= 60; at++) await hers.send(String(at));
		await until("the last one", () => texts(his).at(-1) === "60");
		const late = await mac.line(thing);
		await until("a page", () => late.state.messages.length === 50);
		assert.deepEqual([texts(late)[0], late.state.older], ["11", true]);
		await Promise.all([late.older(), late.older()]);
		assert.deepEqual([texts(late).length, texts(late)[0], late.state.older], [60, "1", false]);
	});

	it("an invite is offered again, and anew once it was used up by its maker", async () => {
		const mac = await device(oleg, "Mac");
		await begin(mac.self);
		const { thing, url } = await mac.contacts.add({ invite: "Kim" }, mac.ctx);
		await until("her name", () => mac.contacts.rows.value?.[0]?.name === "Kim");
		assert.equal(mac.contacts.rows.value![0]!.person, undefined);
		assert.equal((await mac.contacts.link({ thing }, mac.ctx)).url, url);
		await t.host.root(async (ctx) => {
			const people = await ctx.get(server.People, {});
			const link = url!.slice(url!.search(/[#/][^#/]*$/) + 1);
			await people.redeemInvite({ link, person: oleg.person }, ctx);
		}, context);
		await enters(mac, thing);
		await until("still invited", () => mac.contacts.rows.value?.[0]?.person === undefined);
		const { url: next } = await mac.contacts.link({ thing }, mac.ctx);
		assert.notEqual(next, url);
		const kim = await device(await joins(next, "Kim M."), "Laptop");
		await enters(kim, thing);
		await until("her own name", () => mac.contacts.rows.value?.[0]?.name === "Kim M.");
		await assert.rejects(mac.contacts.link({ thing }, mac.ctx), /joined/);
	});

	it("removing a contact takes the messages, the keys, and them out of the chats named", async () => {
		const { mac, kim, his, thing } = await together();
		await his.send("bye");
		const [chat, kept] = [await session("Deploy fix"), await session("Landing page")];
		for (const each of [chat, kept]) await role(each, kim, "participant");
		await mac.contacts.remove({ thing, chats: [chat] }, mac.ctx);
		await until("no contact", () => mac.contacts.rows.value?.length === 0);
		await t.host.root(async (ctx) => {
			const store = await ctx.get(stores.TalkStore, {});
			const things = await ctx.get(server.Things, {});
			const end = Date.now() + 5000;
			while ((await store.pair({ thing }, ctx)) !== null && Date.now() < end)
				await new Promise((resolve) => setTimeout(resolve, 50));
			assert.equal(await store.pair({ thing }, ctx), null);
			assert.deepEqual((await store.page({ thing }, ctx)).rows, []);
			assert.deepEqual(await store.listed({ list: guestList(thing) }, ctx), []);
			assert.equal(await things.nameOf({ thing }, ctx), null);
		}, context);
		assert.deepEqual([await roleOf(chat, kim), await roleOf(kept, kim)], [undefined, "participant"]);
	});

	/** An agent chat in Global. */
	async function session(name: string): Promise<WorkspaceId> {
		const root = await pi();
		const provider = await testing.testModelProvider(t, { workspace: root, by: oleg, script: ["Here."] }, context);
		const model = { provider, model: testing.ids.model("faux-1"), thinking: "off" } as const;
		return t.host.root(async (ctx) => {
			const things = await ctx.get(server.Things, {});
			const by = { kind: "person", person: oleg.person } as const;
			const made = await server.makeWorkspace(
				things,
				sessions.SessionWorkspace,
				{ workspace: root, name, input: { model }, by },
				ctx,
			);
			return made.workspace;
		}, context);
	}
	async function role(workspace: WorkspaceId, who: Person, given: "participant" | "viewer"): Promise<void> {
		const ctx = await linked(oleg);
		const share = v1.withTicks(await ctx.get(v1.Workspace, { workspace }), "share")!;
		await share.setRole({ party: { kind: "person", person: who.person }, role: given }, ctx);
	}
	async function roleOf(workspace: WorkspaceId, who: Person): Promise<string | undefined> {
		return t.host.root(async (ctx) => {
			const answer = await (await ctx.get(server.Things, {})).answerOf(
				{ workspace, thing: workspace, callerKey: server.callerKey(who) },
				ctx,
			);
			return answer === undefined || answer === null ? undefined : "participant";
		}, context);
	}
});
