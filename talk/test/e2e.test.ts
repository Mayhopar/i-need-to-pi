// Talk on Pi Roam's real server: two people, each device with a store of its own and the page's own code (line.ts), over
// links signed in as them. Needs Pi Roam and its Node; skipped without them.
//
//   node --import @earendil-works/pi-roam/v1/testing/register --test talk/test/e2e.test.ts

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { newKeys, sealOf } from "../crypto.ts";
import { enter, type Line } from "../line.ts";
import { devicesOn, kit, type Owned, type Person, type Server, texts, vault } from "./kit.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("Talk on a server", { skip: kit === null ? "Pi Roam and its Node are needed" : false }, () => {
	const [v1, testing, server, sessions, own, stores, , { MySignIns }] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	let t: Server;
	let oleg: Person;
	let people: ReturnType<typeof devicesOn>;
	const device = (...args: Parameters<typeof people.device>) => people.device(...args);
	const linked = (who: Person) => people.linked(who);
	const joins = (url: string, name: string) => people.joins(url, name);
	const enters = (who: Owned, thing: ThingId) => people.enters(who, thing);
	const pi = () => people.pi();

	beforeEach(async () => {
		t = await testing.testServer({ plugins: [ROOT, testing.TEST_MODEL_PROVIDER] }, context);
		people = devicesOn(t);
		oleg = await testing.owner(t, context);
	});
	afterEach(async () => {
		await people?.close();
		await t?.close(context);
	});

	/** Waits until `check` holds, saying what it waited for. */
	async function until(what: string, check: () => boolean): Promise<void> {
		const end = Date.now() + 15_000;
		while (!check()) {
			if (Date.now() > end) assert.fail(`waited for ${what}; errors: ${people.errors.map(String).join("; ")}`);
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}
	const says = (line: Line, ...wanted: string[]) =>
		until(
			`${JSON.stringify(wanted)}, not ${JSON.stringify(line.state)}`,
			() => JSON.stringify(texts(line)) === JSON.stringify(wanted),
		);
	const stands = (line: Line, kind: Line["state"]["kind"]) =>
		until(`${kind}, not ${line.state.kind}`, () => line.state.kind === kind);

	/** Oleg on his Mac and Kim on her laptop (signed in by `provider`), invited by a link, both in the conversation. */
	async function together(provider?: string) {
		const mac = await device(oleg, "Chrome on Mac");
		const { thing, url } = await mac.add({ invite: "Kim" });
		const kim = await joins(url!, "Kim");
		const laptop = await device(kim, "Firefox on Linux", provider);
		await enters(laptop, thing);
		const [his, hers] = [await mac.line(thing), await laptop.line(thing)];
		await stands(his, "ready");
		await stands(hers, "ready");
		return { mac, thing, kim, laptop, his, hers };
	}

	/** Everything the server keeps of Talk, as text. */
	const stored = async (thing: ThingId) =>
		t.host.root(async (ctx) => {
			const store = await ctx.get(stores.TalkStore, {});
			return JSON.stringify([
				await store.page({ thing }, ctx),
				await store.pair({ thing }, ctx),
				(await store.devices.of.page({ persons: [oleg.person] }, 50, ctx)).items,
				(await store.boxes.of.page({ things: [thing] }, 50, ctx)).items,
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
		assert.deepEqual(people.errors, []);
	});

	it("a contact added by name joins without a link, once", async () => {
		const mac = await device(oleg, "Mac");
		const leo = await testing.person(t, { name: "Leo" }, context);
		const { thing, url } = await mac.add({ person: leo.person });
		assert.equal(url, undefined);
		const his = await mac.line(thing);
		await stands(his, "alone");
		const phone = await device(leo, "Phone");
		const theirs = await phone.line(thing);
		await stands(theirs, "ready");
		await theirs.send("hi");
		await says(his, "hi");
		await assert.rejects(mac.add({ person: leo.person }), /already/);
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

	/** The browser of `who` with its storage cleared, or a tab of it under another key. */
	const comesAnew = (who: Owned, name: string, more: object = {}) =>
		enter(vault(), name, (args) => who.contacts.enter({ ...args, ...more }, who.ctx));
	/** How this device sees the person's list. */
	const ownRow = (who: Owned, id = who.id) => who.contacts.own.value?.find((each) => each.id === id);
	const waits = (who: Owned) => until(`${who.id} there, not counting`, () => ownRow(who)?.counts === false);
	const counts = (who: Owned, id = who.id) => until(`${id} counting`, () => ownRow(who, id)?.counts === true);

	it("his browser signed in by the account reads by itself, one opened by a link from the machine waits", async () => {
		const { hers, thing } = await together();
		await hers.send("one");
		const phone = await device(oleg, "Phone", "radius");
		const its = await phone.line(thing);
		await says(its, "one");
		await its.send("two");
		await says(hers, "one", "two");
		const linked = await device(oleg, "Linked", "owner");
		const waiting = await linked.line(thing);
		await stands(waiting, "waits");
		await waits(linked);
		const talk = await linked.ctx.get(own.Conversation, { thing });
		assert.deepEqual(waiting.state.messages, []);
		const boxes = talk.boxes.value ?? [];
		assert.ok(boxes.some(({ device: to }) => to === phone.id) && !boxes.some(({ device: to }) => to === linked.id));
		const box = { n: 1, device: linked.id, box: "AAAA" };
		await assert.rejects(talk.putBoxes({ boxes: [box] }, linked.ctx), /does not count/);
		await assert.rejects(talk.putKey({ n: 2, boxes: [{ ...box, n: 2 }] }, linked.ctx), /does not count/);
		await assert.rejects(talk.say({ id: "x", n: 1, body: "b", pictures: [] }, linked.ctx), /does not count/);
		assert.deepEqual(people.errors, []);
	});

	it("a link from the machine is enough for his first device as he adds a contact on it", async () => {
		const first = await device(oleg, "Mac", "owner", vault(), true);
		await counts(first);
		const second = await device(oleg, "Other", "owner");
		await waits(second);
		// Adding one is no way in where there are others.
		await waits(await device(oleg, "Third", "owner", vault(), true));
	});

	it("a browser by a link that only opens Pi is nobody's first device", async () => {
		const leo = await testing.person(t, { name: "Leo" }, context);
		const things = await testing.thingsStore(t.host, context);
		await things.setOwner({ person: leo.person, owner: true }, context as never);
		const leos = await device(leo, "Leo's", "radius");
		await until("Leo an owner", () => leos.contacts.me.value?.owner === true);
		const { thing } = await leos.add({ person: oleg.person });
		// An agent looks at a page, before Oleg ever used Talk.
		const agents = await device(oleg, "Agent's", "owner");
		await waits(agents);
		await stands(await agents.line(thing), "waits");
		const theirs = await leos.line(thing);
		await stands(theirs, "alone");
		// His own comes in by a press there, or by the account.
		await agents.contacts.allow({ device: agents.id }, agents.ctx);
		await counts(agents);
		await stands(theirs, "ready");
	});

	/** What the lines of new devices say. */
	const news = (line: Line) => line.state.came.map(({ name }) => name).join();

	it("a browser that waited is announced when it comes in, and the line stays after its sign-in ended", async () => {
		const { mac, hers, thing } = await together();
		const linked = await device(oleg, "Linked", "owner");
		await waits(linked);
		await hers.send("while it waits");
		await until("the message", () => hers.state.messages.length === 1);
		assert.equal(news(hers), "");
		await new Promise((resolve) => setTimeout(resolve, 5));
		await mac.contacts.allow({ device: linked.id }, mac.ctx);
		await until("the line", () => news(hers) === "Linked");
		const { at, mine } = hers.state.came[0]!;
		assert.ok(at > hers.state.messages[0]!.at);
		assert.equal(mine, false);
		// Its storage cleared, it waits again, and what was said stays.
		await comesAnew(linked, "Linked, cleared");
		await until("it waiting", () => mac.contacts.own.value?.some(({ name }) => name === "Linked, cleared") === true);
		await people.endsSignIn(oleg, linked.signIn!);
		await until("it out", () => mac.contacts.own.value!.filter(({ counts }) => counts).length === 1);
		await hers.send("later");
		await until("the message", () => hers.state.messages.length === 2);
		assert.deepEqual(hers.state.came, [{ name: "Linked", at, mine }]);

		// One by the account, whose sign-in ends, and the same browser again: said once, at its first time.
		const phone = await device(oleg, "Phone", "radius");
		await until("the phone's line", () => news(hers) === "Linked,Phone");
		await people.endsSignIn(oleg, phone.signIn!);
		await until("the phone out", () => ownRow(mac, phone.id)?.counts === false);
		const came = hers.state.came;
		await device(oleg, "Phone", "radius", phone.vault);
		await counts(mac, phone.id);
		await hers.send("last");
		await until("the message", () => hers.state.messages.length === 3);
		assert.deepEqual(hers.state.came, came);
		assert.equal(news(await mac.line(thing)), "");
	});

	it("a device from before the conversation is not announced in it", async () => {
		await device(oleg, "Mac", "radius");
		const phone = await device(oleg, "Phone", "radius");
		const kim = await device(await testing.person(t, { name: "Kim" }, context), "Laptop");
		const { thing } = await phone.add({ person: kim.who.person });
		const hers = await kim.line(thing);
		await stands(hers, "ready");
		assert.equal(news(hers), "");
		await device(oleg, "Tablet", "radius");
		await until("the new one alone", () => news(hers) === "Tablet");
	});

	it("a waiting browser doesn't say that its person is here", async () => {
		const mac = await device(oleg, "Mac", "radius");
		const kim = await device(await testing.person(t, { name: "Kim" }, context), "Laptop", "radius");
		await mac.add({ person: kim.who.person });
		const here = () => kim.contacts.rows.value?.[0]?.here;
		await until("him here", () => here() === true);
		await people.endsSignIn(oleg, mac.signIn!);
		await until("him gone", () => here() === false);
		const linked = await device(oleg, "Linked", "owner");
		await waits(linked);
		// What Kim is shown after it came: her own new name comes with it.
		await kim.contacts.enter({ seal: kim.seal, name: "Laptop anew" }, kim.ctx);
		await until("her name", () => ownRow(kim)?.name === "Laptop anew");
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(here(), false);
		await linked.contacts.allow({ device: linked.id }, linked.ctx);
		await until("him here once it counts", () => here() === true);
	});

	it("a key nobody has is not let in, and jams nothing", async () => {
		const { mac, laptop, thing, his, hers } = await together();
		await hers.send("one");
		const ask = (seal: string) => laptop.contacts.enter({ seal, name: "Bad" }, laptop.ctx);
		// No key at all, one of the wrong length, one that seals for everybody.
		for (const seal of ["!!", "AAAA", "A".repeat(43)]) await assert.rejects(ask(seal), /key/);
		// A key like any other, that this browser doesn't have.
		const box = await ask(await sealOf(await newKeys()));
		assert.equal(typeof box, "string");
		assert.equal(ownRow(laptop)?.name, "Firefox on Linux");
		assert.equal(laptop.contacts.own.value!.length, 1);
		const phone = await device(oleg, "Phone", "radius");
		const its = await phone.line(thing);
		await says(its, "one");
		await its.send("two");
		await says(his, "one", "two");
		await says(hers, "one", "two");
		await counts(mac);
		assert.deepEqual(people.errors, []);
	});

	it("a message that can't be read yet is not seen by writing beside it", async () => {
		const mac = await device(oleg, "Mac", "radius");
		const kim = await device(await testing.person(t, { name: "Kim" }, context), "Laptop");
		const { thing } = await mac.add({ person: kim.who.person });
		const hers = await kim.line(thing);
		await stands(hers, "ready");
		await hers.send("call me");
		hers.close();
		const phone = await device(oleg, "Phone", "radius");
		const its = await phone.line(thing);
		await says(its, "locked");
		await its.send("anyone there?");
		await says(its, "locked", "anyone there?");
		await until("both messages told", () => mac.contacts.rows.value?.[0]?.at === its.state.messages[1]!.at);
		assert.equal(mac.contacts.rows.value![0]!.unread, true);
	});

	it("a link the machine's browser makes for another device waits too, a contact's own doesn't", async () => {
		const { mac, thing, kim, hers } = await together();
		await hers.send("one");
		// As Pi's settings do it: Sign in another device, pressed in the browser the machine's link opened.
		const { token } = await people.signsIn(oleg, "owner");
		const byMachine = await people.linked(oleg, token);
		const mine = await byMachine.get(MySignIns, {});
		const { url } = await mine.linkDevice({ origin: `http://127.0.0.1:${t.port}` }, byMachine);
		const [address, secret] = url.split("#");
		const answer = await fetch(address!, { method: "POST", body: JSON.stringify({ token: secret }) });
		const second = await people.deviceBy(oleg, "Second", ((await answer.json()) as { token: string }).token);
		await stands(await second.line(thing), "waits");
		await waits(second);
		await mac.contacts.allow({ device: second.id }, mac.ctx);
		await says(await second.line(thing), "one");
		// Nothing on the Pi's machine signs in as her.
		await says(await (await device(kim, "Phone", "link")).line(thing), "one");
	});

	it("with none of his devices left a browser by a link comes in only by a press", async () => {
		const mac = await device(oleg, "Mac", "radius");
		const kim = await device(await testing.person(t, { name: "Kim" }, context), "Laptop");
		const { thing } = await mac.add({ person: kim.who.person });
		const hers = await kim.line(thing);
		await stands(hers, "ready");
		await hers.send("one");
		const [linked, other] = [await device(oleg, "Linked", "owner"), await device(oleg, "Other", "owner")];
		const line = await linked.line(thing);
		await linked.contacts.ask({ device: linked.id }, linked.ctx);
		await until("the ask", () => (ownRow(mac, linked.id)?.asked ?? 0) > 0);
		await mac.contacts.refuse({ device: linked.id }, mac.ctx);
		const press = (who: Owned, id = who.id) => who.contacts.allow({ device: id }, who.ctx);
		await assert.rejects(press(linked), /does not count/);

		await people.endsSignIn(oleg, mac.signIn!);
		await until("the Mac out", () => ownRow(linked, mac.id)?.counts === false);
		// Reloaded, under another name, or with its storage cleared: it waits as before, and so does one that comes now.
		await linked.contacts.enter({ seal: linked.seal, name: "Linked" }, linked.ctx);
		await linked.contacts.enter({ seal: linked.seal, name: "Linked anew" }, linked.ctx);
		await until("its new name", () => ownRow(linked)?.name === "Linked anew");
		const late = await device(oleg, "Late", "owner");
		await comesAnew(late, "Late, cleared");
		await until("it in the old one's place", () => ownRow(linked, late.id) === undefined);
		await until("four, none counting", () => {
			const all = linked.contacts.own.value ?? [];
			return all.length === 4 && all.every(({ counts }) => !counts);
		});
		assert.equal(line.state.kind, "waits");
		assert.deepEqual(line.state.messages, []);

		// Each for itself alone, and of two at once one.
		await assert.rejects(press(linked, other.id), /does not count/);
		const both = await Promise.allSettled([press(linked), press(other)]);
		assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		const [one, two] = both[0]!.status === "fulfilled" ? [linked, other] : [other, linked];
		await counts(one);
		await waits(two);
		await assert.rejects(press(two), /does not count/);
		await says(await one.line(thing), "one");
		// With the account there again nothing is to press.
		await says(await (await device(oleg, "Phone", "radius")).line(thing), "one");
	});

	it("a device whose sign-in Pi doesn't know any more keeps the provider it had", async () => {
		const mac = await device(oleg, "Mac", "radius");
		const linked = await device(oleg, "Linked", "owner");
		const kept = () =>
			t.host.root(async (ctx) => {
				const store = await ctx.get(stores.TalkStore, {});
				const caller = { person: oleg.person, signIn: linked.signIn!, signIns: [] };
				const row = { id: linked.id, seal: linked.seal, name: "Late", provider: "", isProven: false, adds: false };
				assert.equal(await store.enter({ caller, ...row }, ctx), true);
				const { items } = await store.devices.of.page({ persons: [oleg.person] }, 50, ctx);
				return items.find(({ id }) => id === linked.id);
			}, context);
		await waits(linked);
		const row = await kept();
		assert.deepEqual([row?.name, row?.provider, row?.allowed], ["Late", "owner", false]);
		await counts(mac);
	});

	it("a device that signs in anew is the same one, and nobody passes for it by its public key", async () => {
		const { mac, hers, thing } = await together();
		await hers.send("one");
		const phone = await device(oleg, "Phone", "radius");
		await says(await phone.line(thing), "one");
		const linked = await device(oleg, "Linked", "owner");
		await waits(linked);
		for (const { id, seal } of [mac, phone]) {
			const box = await linked.contacts.enter({ seal, name: "Mine" }, linked.ctx);
			assert.equal(typeof box, "string");
			assert.equal(typeof (await linked.contacts.enter({ seal, name: "Mine", proof: box! }, linked.ctx)), "string");
			await assert.rejects(linked.contacts.allow({ device: linked.id }, linked.ctx), /does not count/);
			assert.notEqual(ownRow(mac, id)?.name, "Mine");
		}
		await people.endsSignIn(oleg, phone.signIn!);
		await until("the phone out", () => ownRow(mac, phone.id)?.counts === false);
		const again = await device(oleg, "Phone", "radius", phone.vault);
		assert.equal(again.id, phone.id);
		await counts(mac, phone.id);
		await says(await again.line(thing), "one");
	});

	it("two tabs of a browser that signed in anew come in together", async () => {
		const { mac } = await together();
		const phone = await device(oleg, "Phone", "radius");
		await people.endsSignIn(oleg, phone.signIn!);
		await until("the phone out", () => ownRow(mac, phone.id)?.counts === false);
		const { token } = await people.signsIn(oleg, "radius");
		// Each has its box before either says what is in it.
		const both = Promise.withResolvers<void>();
		let asked = 0;
		const tab = async () => {
			const ctx = await people.linked(oleg, token);
			const contacts = await ctx.get(own.Contacts, {});
			await enter(phone.vault, "Phone", async (args) => {
				const answer = await contacts.enter(args, ctx);
				if (++asked === 2) both.resolve();
				await both.promise;
				return answer;
			});
		};
		await Promise.all([tab(), tab()]);
		await counts(mac, phone.id);
	});

	it("allowed on one of his devices it reads everything, refused it may ask again", async () => {
		const { mac, hers, thing } = await together();
		await hers.send("one");
		const linked = await device(oleg, "Linked", "owner");
		const line = await linked.line(thing);
		const asked = (is: boolean) => until(`asked: ${is}`, () => (ownRow(mac, linked.id)?.asked ?? 0) > 0 === is);
		await waits(linked);
		await asked(false);
		await linked.contacts.ask({ device: linked.id }, linked.ctx);
		await asked(true);
		await mac.contacts.refuse({ device: linked.id }, mac.ctx);
		await asked(false);
		assert.equal(ownRow(linked)?.counts, false);
		await linked.contacts.ask({ device: linked.id }, linked.ctx);
		await asked(true);
		await mac.contacts.allow({ device: linked.id }, mac.ctx);
		await says(line, "one");
		await line.send("two");
		await says(hers, "one", "two");
		// It is allowed for good: also as it comes again.
		await linked.contacts.enter({ seal: linked.seal, name: "Linked anew" }, linked.ctx);
		await until("its new name", () => ownRow(mac, linked.id)?.name === "Linked anew");
		assert.equal(ownRow(mac, linked.id)?.counts, true);
	});

	it("only a device that counts lets another in, and nobody lets in themselves", async () => {
		const { mac, laptop } = await together();
		const [one, two] = [await device(oleg, "One", "owner"), await device(oleg, "Two", "owner")];
		await waits(one);
		for (const { id } of [one, two]) {
			await assert.rejects(one.contacts.allow({ device: id }, one.ctx), /does not count/);
			await assert.rejects(one.contacts.refuse({ device: id }, one.ctx), /does not count/);
		}
		// Nor for another of the person's, nor for somebody else's.
		await assert.rejects(one.contacts.ask({ device: two.id }, one.ctx), /does not count/);
		await assert.rejects(laptop.contacts.allow({ device: one.id }, laptop.ctx), /no such device/);
		// Another browser under the same sign-in is that one with its storage cleared: it waits too.
		await comesAnew(one, "One again");
		await until("it in the old one's place", () => ownRow(mac, one.id) === undefined);
		assert.deepEqual(
			mac.contacts.own.value?.map(({ name, counts }) => [name, counts]),
			[
				["Chrome on Mac", true],
				["Two", false],
				["One again", false],
			],
		);
	});

	it("ending a sign-in in Pi's settings takes the device out", async () => {
		const { mac, his, hers, thing } = await together();
		const phone = await device(oleg, "Phone", "radius");
		const its = await phone.line(thing);
		await hers.send("one");
		await says(its, "one");
		await says(his, "one");
		const talk = await mac.ctx.get(own.Conversation, { thing });
		await until("a key of its own", () => talk.boxes.value?.some(({ device: to }) => to === phone.id) === true);
		// Written in the same breath: the server judges by the sign-ins there are, not by what it showed.
		await people.endsSignIn(oleg, phone.signIn!);
		await hers.send("two");
		await his.send("three");
		await says(his, "one", "two", "three");
		await says(hers, "one", "two", "three");
		assert.equal(ownRow(mac, phone.id)?.counts, false);
		const under = (seq: number) => {
			const { n } = his.state.messages[seq - 1]!;
			return talk.boxes.value!.filter((box) => box.n === n).map(({ device: to }) => to);
		};
		assert.ok(under(1).includes(phone.id));
		for (const seq of [2, 3]) assert.ok(under(seq).length === 2 && !under(seq).includes(phone.id));
		// Its page heard nothing more.
		assert.deepEqual(texts(its), ["one"]);
	});

	it("with all of one's devices gone the other's open page gives a new one the old messages", async () => {
		const { laptop, thing, kim, his, hers } = await together("radius");
		await his.send("one");
		await says(hers, "one");
		await people.endsSignIn(kim, laptop.signIn!);
		const phone = await device(kim, "New", "radius");
		const its = await phone.line(thing);
		await says(its, "one");
		await its.send("two");
		await says(his, "one", "two");
	});

	it("a call says nothing of who or which sign-in it is: the server knows", async () => {
		const { mac, laptop, thing, kim } = await together();
		const linked = await device(oleg, "Linked", "owner");
		await waits(linked);
		const lies = { person: kim.person, signIn: mac.signIn, provider: "radius", allowed: true, by: "guest" };
		// Refused for its shape, or taken without what it claims; either way it waits, as his.
		await comesAnew(linked, "Liar", lies).catch(() => {});
		await comesAnew(linked, "Liar");
		await until("it in his list", () => mac.contacts.own.value?.some(({ name }) => name === "Liar") === true);
		assert.equal(mac.contacts.own.value!.find(({ name }) => name === "Liar")!.counts, false);
		assert.deepEqual(
			laptop.contacts.own.value?.map(({ name }) => name),
			["Firefox on Linux"],
		);
		// Another person's key under one's own name takes nothing of theirs.
		await linked.contacts.enter({ seal: laptop.seal, name: "Hers" }, linked.ctx);
		await until("both as they were", () => ownRow(laptop)?.name === "Firefox on Linux" && ownRow(laptop)!.counts);
		const talk = await mac.ctx.get(own.Conversation, { thing });
		assert.deepEqual(
			talk.devices.value?.map(({ by }) => by),
			["host", "guest"],
		);
	});

	it("the server takes no message under a key that is not the newest", async () => {
		const { mac, laptop, his, thing } = await together();
		await his.send("one");
		const talk = await laptop.ctx.get(own.Conversation, { thing });
		assert.equal(await talk.say({ id: "s", n: 7, body: "b", pictures: [] }, laptop.ctx), null);
		const box = { n: 3, device: mac.id, box: "AAAA" };
		assert.equal(await talk.putKey({ n: 3, boxes: [box] }, laptop.ctx), false);
	});

	it("an Admin of Global who opens an invited contact's thing does not become the contact", async () => {
		const mac = await device(oleg, "Mac");
		const { thing, url } = await mac.add({ invite: "Kim" });
		const root = await pi();
		const leo = await testing.person(t, { name: "Leo", in: [root], role: "admin" }, context);
		await enters(await device(leo, "Leo's"), thing);
		assert.equal(mac.contacts.rows.value?.[0]?.person, undefined);
		const kim = await device(await joins(url!, "Kim"), "Laptop");
		await enters(kim, thing);
		await until("her", () => mac.contacts.rows.value?.[0]?.person === kim.who.person);
	});

	it("two devices sending at once end up under one key", async () => {
		const mac = await device(oleg, "Mac");
		for (let round = 0; round < 3; round++) {
			const leo = await testing.person(t, { name: `Leo ${round}` }, context);
			const { thing } = await mac.add({ person: leo.person });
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
		const { thing, url } = await mac.add({ invite: "Kim" });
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
			assert.deepEqual((await store.boxes.of.page({ things: [thing] }, 50, ctx)).items, []);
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
