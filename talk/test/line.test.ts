// A conversation against someone who can write whatever they like where the server keeps it, and sign in as its people,
// but has no device of theirs: what the pages do then. The server is a stand-in here, honest until a test changes it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardOf, decrypt, deviceId, fromText, type Keys, newKeys, open, signed, utf8 } from "../crypto.ts";
import { boxAbout, type Device, guestList, hostList, lettingIn, type Signature } from "../devices.ts";
import { begin, Line, markOwn, noteAdded, type Said, type Seen, thisDevice, useCode, type Vault } from "../line.ts";

const THING = "t1";
type Row = { -readonly [K in keyof Device]: Device[K] };
type Box = Seen["boxes"][number];

function vault(): Vault {
	const kept = new Map<string, string>();
	let keys: Promise<Keys> | undefined;
	return {
		keys: () => {
			keys ??= newKeys();
			return keys;
		},
		renew: () => {
			keys = newKeys();
			return keys;
		},
		recall: async (name) => kept.get(name),
		remember: async (name, value) => void (value === undefined ? kept.delete(name) : kept.set(name, value)),
	};
}

/** The server's side: what it keeps, open to a test, and what it answers. */
class Stand {
	about: Seen["about"] = { host: "oleg", guest: "kim", names: { host: "Oleg", guest: "Kim" } };
	lists: Record<string, Row[]> = {};
	boxes: Box[] = [];
	rows: (Said & { -readonly [K in keyof Said]: Said[K] })[] = [];
	pieces = new Map<string, { bytes: Uint8Array; of: number }>();
	lines = new Set<Line>();
	/** Asked before a call is answered: a test's way to be in between. */
	before: (call: string) => Promise<void> | void = () => {};
	#clock = 1000;

	list(name: string): Row[] {
		this.lists[name] ??= [];
		return this.lists[name];
	}
	seen(): Seen {
		const copy = (rows: readonly Row[]) => rows.map((row) => ({ ...row }));
		return {
			about: this.about,
			devices: { host: copy(this.list(hostList(this.about.host))), guest: copy(this.list(guestList(THING))) },
			boxes: [...this.boxes],
			last: this.rows.at(-1)?.seq ?? 0,
		};
	}
	tell(): void {
		for (const line of this.lines) line.see(this.seen());
	}
	#enter(list: string, device: Omit<Device, "at">, letIn?: Signature): void {
		const rows = this.list(list);
		if (!rows.some(({ id }) => id === device.id)) rows.push({ ...device, at: ++this.#clock, letIn });
		this.tell();
	}
	#mark(list: string, device: string, change: Partial<Row>): void {
		Object.assign(this.list(list).find(({ id }) => id === device)!, change);
		this.tell();
	}
	own(person: string) {
		const list = hostList(person);
		return {
			enter: async ({ device, letIn }: { device: Omit<Device, "at">; letIn?: Signature }) =>
				this.#enter(list, device, letIn),
			let: async ({ device, ...letIn }: { device: string } & Signature) => this.#mark(list, device, { letIn }),
			takeOut: async ({ device, ...takenOut }: { device: string } & Signature) =>
				this.#mark(list, device, { takenOut }),
			startOver: async ({ device }: { device: Omit<Device, "at"> }) => {
				this.lists[list] = [];
				this.#enter(list, device);
			},
		};
	}
	wire(): ConstructorParameters<typeof Line>[0]["wire"] {
		const list = guestList(THING);
		return {
			enter: async ({ device }) => this.#enter(list, device),
			let: async ({ device, ...letIn }) => this.#mark(list, device, { letIn }),
			takeOut: async ({ device, ...takenOut }) => this.#mark(list, device, { takenOut }),
			refuse: async ({ device }) => this.#mark(list, device, { refused: true }),
			putKey: async ({ n, boxes }) => {
				await this.before("putKey");
				if (n !== Math.max(0, ...this.boxes.map((box) => box.n)) + 1) return false;
				this.boxes.push(...boxes);
				this.tell();
				return true;
			},
			putBoxes: async ({ boxes }) => {
				for (const box of boxes)
					if (!this.boxes.some((there) => there.n === box.n && there.device === box.device)) this.boxes.push(box);
				this.tell();
			},
			say: async ({ pictures: _pictures, ...message }) => {
				await this.before("say");
				if (message.n !== Math.max(0, ...this.boxes.map((box) => box.n))) return null;
				const seq = (this.rows.at(-1)?.seq ?? 0) + 1;
				this.rows.push({ ...message, seq, at: Date.now() });
				this.tell();
				return { seq, at: Date.now() };
			},
			page: async ({ after }) => ({ rows: this.rows.filter(({ seq }) => seq > (after ?? 0)), more: false }),
			putPiece: async ({ picture, piece, of, bytes }) => {
				await this.before("putPiece");
				this.pieces.set(`${picture} ${piece}`, { bytes, of });
			},
			getPiece: async ({ picture, piece }) => this.pieces.get(`${picture} ${piece}`)!,
		};
	}
}

/** A device of `person`'s; `line` as it opens the conversation. */
function device(stand: Stand, person: string, name: string) {
	const kept = vault();
	const errors: string[] = [];
	/** `says`: the person says at once that they were allowed, as they would after comparing the numbers. */
	const line = (helper?: Awaited<ReturnType<typeof useCode>>, says = true) => {
		const made = new Line({
			...{ thing: THING, me: person, name, vault: kept, helper, wire: stand.wire() },
			onError: (error) => errors.push(String(error)),
			onChange: () => {
				if (says && made.state.kind === "confirm") void made.confirm();
			},
		});
		stand.lines.add(made);
		made.see(stand.seen());
		return made;
	};
	const self = async () => (await thisDevice(kept, name))!;
	return { person, name, vault: kept, wire: stand.own(person), line, self, errors };
}

/** Someone with keys and no way into a page: `reads` is what they can open of what the server has. */
async function intruder(stand: Stand, name: string) {
	const keys = await newKeys();
	const card = await cardOf(keys);
	const id = await deviceId(card);
	const row = (at: number): Row => ({ ...card, id, name, kind: "browser", at });
	const lets = async (list: string, who: Row): Promise<Signature> => ({
		by: id,
		signature: await signed(keys, lettingIn(list, who)),
	});
	const reads = () => opens(stand, id, keys);
	return { keys, id, row, lets, reads };
}

async function opens(stand: Stand, id: string, { seal }: Keys): Promise<string[]> {
	const read: string[] = [];
	for (const box of stand.boxes.filter((each) => each.device === id)) {
		const key = await open(seal, utf8(boxAbout(THING, box.n, id)), fromText(box.box)).catch(() => undefined);
		for (const row of stand.rows) {
			const about = `talk/1|message|${THING}|${row.n}|${row.device}|${row.id}`;
			const plain = key && (await decrypt(key, about, fromText(row.body)).catch(() => undefined));
			if (plain) read.push(JSON.parse(new TextDecoder().decode(plain)).text);
		}
	}
	return read;
}

async function until(what: string, check: () => boolean): Promise<void> {
	const end = Date.now() + 20_000;
	while (!check()) {
		if (Date.now() > end) assert.fail(`waited for ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}
const stands = (line: Line, kind: Line["state"]["kind"]) => until(kind, () => line.state.kind === kind);
const texts = (line: Line) => line.state.messages.map(({ kind, text }) => (kind === "read" ? text : kind));
const says = (line: Line, ...wanted: string[]) => until(wanted.join(), () => texts(line).join() === wanted.join());
/** Lets everything the pages do in answer to a change happen. */
const calm = async (...lines: Line[]) => {
	for (let round = 0; round < 5; round++) {
		await new Promise((resolve) => setTimeout(resolve, 30));
		for (const line of lines) await line.settled();
	}
};

/** Oleg's Mac, which added Kim, and Kim's laptop, in the conversation. */
async function together() {
	const stand = new Stand();
	const mac = device(stand, "oleg", "Mac");
	const code = await begin(mac);
	await noteAdded(mac.vault, THING);
	const laptop = device(stand, "kim", "Laptop");
	const [his, hers] = [mac.line(), laptop.line()];
	await stands(his, "ready");
	await stands(hers, "ready");
	await hers.send("a secret");
	await says(his, "a secret");
	return { stand, mac, code, laptop, his, hers };
}
const own = (stand: Stand) => stand.list(hostList("oleg"));
const guests = (stand: Stand) => stand.list(guestList(THING));

describe("a conversation, with the server in someone else's hands", () => {
	it("another host than before: a page seals nothing, and says so", async () => {
		const { stand, laptop, his, hers } = await together();
		his.close();
		const eve = await intruder(stand, "Mac");
		const kims = await laptop.self();
		const was = stand.about;
		stand.about = { ...was, host: "kim", guest: "oleg" };
		const root = eve.row(0);
		const { keys: _keys, ...hers_ } = kims;
		const row: Row = { ...hers_, at: 1 };
		stand.lists[hostList("kim")] = [root, { ...row, letIn: await eve.lets(hostList("kim"), row) }];
		stand.tell();
		await stands(hers, "swapped");
		assert.deepEqual(await eve.reads(), []);
		stand.about = was;
		stand.tell();
		await stands(hers, "ready");
		await hers.send("after");
		assert.deepEqual(await eve.reads(), []);
	});

	it("a list with someone else first: the recovery code goes by the device it signed", async () => {
		const { stand, mac, code } = await together();
		const eve = await intruder(stand, "Mac");
		const macs = own(stand).find(({ name }) => name === "Mac")!;
		macs.letIn = await eve.lets(hostList("oleg"), macs);
		own(stand).unshift(eve.row(0));
		const spare = device(stand, "oleg", "Spare");
		const helper = await useCode({ ...spare, rows: own(stand), code });
		assert.ok(helper);
		const line = spare.line(helper);
		await stands(line, "ready");
		await says(line, "a secret");
		await line.send("from the spare");
		await calm(line);
		assert.deepEqual(await eve.reads(), []);
		assert.equal(await spare.vault.recall(`first:${hostList("oleg")}`), (await mac.self()).id);
		// A code whose own signature is gone lets nobody in.
		for (const row of own(stand)) if (row.kind === "code") delete row.root;
		const late = device(stand, "oleg", "Late");
		assert.equal(await useCode({ ...late, rows: own(stand), code }), undefined);
	});

	it("a new browser and the one that allows it show other numbers when they see other lists", async () => {
		const { stand, his } = await together();
		const phone = device(stand, "kim", "Phone");
		const third = phone.line();
		await stands(third, "asks");
		await until("the ask", () => his.state.asking.length === 1);
		assert.match(third.state.number!, /^\d{4} \d{4} \d{4}$/);
		assert.equal(his.state.asking[0]!.number, third.state.number);
		assert.deepEqual(
			third.state.before.map(({ name }) => name),
			["Laptop"],
		);
		// Someone puts their own in its place, under its name.
		const eve = await intruder(stand, "Phone");
		guests(stand).find(({ name }) => name === "Phone")!.refused = true;
		guests(stand).push(eve.row(5000));
		stand.tell();
		await until("the other ask", () => his.state.asking[0]?.id === eve.id);
		assert.notEqual(his.state.asking[0]!.number, third.state.number);
		// Another first device of his, for her new tablet alone.
		const macs = own(stand)[0]!;
		own(stand)[0] = eve.row(0);
		const fooled = device(stand, "kim", "Tablet 2").line();
		await stands(fooled, "asks");
		const asked = guests(stand).at(-1)!;
		own(stand)[0] = macs;
		stand.tell();
		await until("both asks", () => his.state.asking.some(({ id }) => id === asked.id));
		assert.notEqual(his.state.asking.find(({ id }) => id === asked.id)!.number, fooled.state.number);
	});

	it("a new device let in by a list of someone else's reads and writes nothing until its person says so", async () => {
		const { stand, his, hers } = await together();
		const eve = await intruder(stand, "Mac");
		const phone = device(stand, "kim", "Phone");
		// Her phone alone is shown another owner's list, which lets it in at once.
		const [real, guestsReal] = [stand.lists[hostList("oleg")]!, guests(stand)];
		for (const line of [his, hers]) stand.lines.delete(line);
		stand.lists[hostList("oleg")] = [eve.row(0)];
		const third = phone.line(undefined, false);
		await stands(third, "asks");
		const asked = guestsReal.find(({ name }) => name === "Phone")!;
		asked.letIn = await eve.lets(guestList(THING), asked);
		stand.tell();
		await stands(third, "confirm");
		await third.send("to Oleg");
		assert.equal(third.state.sending[0]?.failed, true);
		assert.deepEqual(await eve.reads(), []);
		// The number is not the one his Mac shows for it: there is nothing to say yes to.
		stand.lists[hostList("oleg")] = real;
		asked.letIn = undefined;
		his.see(stand.seen());
		await until("the ask", () => his.state.asking.length === 1);
		assert.notEqual(his.state.asking[0]!.number, third.state.number);
	});

	it("only the browser that added the contact takes the first device that comes, and once", async () => {
		const { stand, mac, his, hers } = await together();
		const work = device(stand, "oleg", "Work");
		const { keys: _keys, ...asked } = await work.self();
		await work.wire.enter({ device: asked });
		const { keys, id: by } = await mac.self();
		const row = own(stand).find(({ name }) => name === "Work")!;
		await markOwn({ ...mac, keys, by, device: row, as: "let" });
		await calm(his);
		const eve = await intruder(stand, "Laptop");
		const [kims] = guests(stand);
		const signature = kims!.letIn;
		assert.ok(signature);
		kims!.letIn = undefined;
		guests(stand).unshift(eve.row(0));
		const second = work.line();
		await until("two asks", () => second.state.asking.length === 2);
		// Hers says its number, for a browser of his that doesn't know it.
		hers.see(stand.seen());
		await until("her number", () => hers.state.number !== undefined);
		assert.equal(second.state.asking.find(({ id }) => id === kims!.id)!.number, hers.state.number);
		await calm(second, his);
		assert.equal(guests(stand)[0]!.letIn, undefined);
		// The Mac, which knows hers, goes on with hers.
		assert.equal(his.state.kind, "ready");
		assert.deepEqual(
			his.state.theirs.map(({ id }) => id),
			[kims!.id],
		);
		kims!.letIn = signature;
		stand.tell();
		await stands(second, "ready");
		await hers.send("after");
		await says(second, "a secret", "after");
		assert.deepEqual(await eve.reads(), []);
	});

	it("whoever opened the invite first is named to the contact, and in the lists to compare", async () => {
		const stand = new Stand();
		const mac = device(stand, "oleg", "Mac");
		await begin(mac);
		await noteAdded(mac.vault, THING);
		const eve = await intruder(stand, "Curl on Linux");
		guests(stand).push(eve.row(10));
		const his = mac.line();
		await stands(his, "ready");
		assert.deepEqual(
			his.state.theirs.map(({ name }) => name),
			["Curl on Linux"],
		);
		const hers = device(stand, "kim", "Laptop").line();
		await stands(hers, "asks");
		assert.deepEqual(
			hers.state.before.map(({ name }) => name),
			["Curl on Linux"],
		);
	});

	it("a device that is taken out gets no further message, whatever it did before", async () => {
		const { stand, his, hers } = await together();
		const phone = device(stand, "kim", "Phone");
		const third = phone.line();
		await until("the ask", () => his.state.asking.length === 1);
		await his.allow(his.state.asking[0]!);
		await stands(third, "ready");
		// It makes the next key itself, good for nobody else.
		const thief = await phone.self();
		const newest = Math.max(...stand.boxes.map(({ n }) => n));
		const rubbish = stand.boxes
			.filter(({ n }) => n === newest)
			.map(({ device: to }) => ({
				to,
				box: to === thief.id ? stand.boxes.find((b) => b.device === to)!.box : "AAAA",
			}));
		const made: Box[] = [];
		for (const { to, box } of rubbish) {
			const statement = `${boxAbout(THING, newest + 1, to)}|${box}`;
			const signature = await signed(thief.keys, statement);
			made.push({ n: newest + 1, device: to, box, by: thief.id, signature });
		}
		third.close();
		stand.lines.delete(third);
		stand.boxes.push(...made);
		stand.tell();
		await calm(his, hers);
		await his.takeOut(his.state.theirs.find(({ name }) => name === "Phone")!);
		await calm(his, hers);
		await his.send("the thief is out");
		await says(hers, "a secret", "the thief is out");
		assert.ok(!(await opens(stand, thief.id, thief.keys)).includes("the thief is out"));
	});

	it("sends nothing while a new key is due and can't be made, and seals anew what was on its way", async () => {
		const { stand, his, hers } = await together();
		const phone = device(stand, "kim", "Phone");
		const third = phone.line();
		await until("the ask", () => his.state.asking.length === 1);
		await his.allow(his.state.asking[0]!);
		await stands(third, "ready");
		const thief = await phone.self();
		third.close();
		stand.lines.delete(third);
		// Taken out while a picture goes up: the message is not sent under the key it began with.
		let took = false;
		stand.before = async (call) => {
			if (call !== "putPiece" || took) return;
			took = true;
			await his.takeOut(his.state.theirs.find(({ name }) => name === "Phone")!);
			await calm(his);
		};
		await hers.send("with a picture", [{ type: "image/png", width: 1, height: 1, bytes: new Uint8Array(9) }]);
		await says(his, "a secret", "with a picture");
		assert.ok(!(await opens(stand, thief.id, thief.keys)).includes("with a picture"));

		// No new key can be put: the message stays unsent, and the page says why.
		stand.before = (call) => {
			if (call === "putKey") throw new Error("no key today");
		};
		const tablet = device(stand, "kim", "Tablet").line();
		await until("the ask", () => his.state.asking.length === 1);
		await his.allow(his.state.asking[0]!);
		await stands(tablet, "ready");
		await his.takeOut(his.state.theirs.find(({ name }) => name === "Tablet")!);
		await calm(his);
		await his.send("not now");
		assert.equal(his.state.sending[0]?.failed, true);
		assert.equal(stand.rows.length, 2);
	});

	it("Continue after a change gives nobody the old messages", async () => {
		const { stand, his, mac, hers } = await together();
		hers.close();
		const eve = await intruder(stand, "Laptop");
		stand.lists[guestList(THING)] = [eve.row(1)];
		own(stand).push(eve.row(9000));
		stand.tell();
		await stands(his, "changed");
		await his.accept();
		await until("the ask", () => his.state.asking.length === 1);
		await calm(his);
		assert.equal(his.state.kind, "alone");
		assert.deepEqual(await eve.reads(), []);
		assert.equal(await mac.vault.recall(`first:${hostList("oleg")}`), (await mac.self()).id);
	});

	it("an old message in another place says when it was sent, and one put in twice is not shown again", async () => {
		const { stand, mac, his, hers } = await together();
		await his.send("yes, do it");
		await hers.send("shall I delete production?");
		await says(his, "a secret", "yes, do it", "shall I delete production?");
		const [, yes] = stand.rows;
		stand.rows.push({ ...yes!, seq: 4 });
		// Moved behind the question, as if it were the answer.
		const later = Date.now() + 60 * 60 * 1000;
		stand.tell();
		await until("four", () => hers.state.messages.length === 4);
		assert.equal(hers.state.messages[3]!.kind, "unchecked");
		stand.rows = [stand.rows[0]!, stand.rows[2]!, { ...yes!, seq: 5, at: later }];
		his.close();
		const again = mac.line();
		await stands(again, "ready");
		const moved = again.state.messages.at(-1)!;
		assert.deepEqual([moved.text, moved.moved], ["yes, do it", true]);
		assert.ok(moved.at < later - 30 * 60 * 1000);
	});

	it("starting over on the first browser after a thief took it out: she is told, and the thief hears no more", async () => {
		const { stand, mac, his, hers } = await together();
		const phone = device(stand, "oleg", "Phone");
		const { keys: _keys, ...asked } = await phone.self();
		await phone.wire.enter({ device: asked });
		const macs = await mac.self();
		const row = own(stand).find(({ name }) => name === "Phone")!;
		await markOwn({ ...mac, keys: macs.keys, by: macs.id, device: row, as: "let" });
		await calm(his, hers);
		const thief = await phone.self();
		const first = own(stand).find(({ id }) => id === macs.id)!;
		await markOwn({ ...phone, keys: thief.keys, by: thief.id, device: first, as: "takeOut" });
		await calm(his, hers);
		assert.equal(his.state.kind, "out");
		await begin({ ...mac, over: true });
		await stands(hers, "changed");
		await hers.send("to the thief?");
		assert.equal(hers.state.sending[0]?.failed, true);
		await hers.again(hers.state.sending[0]!.id, true);
		await hers.accept();
		// His browser knows her device from before; one that didn't would ask.
		await stands(his, "ready");
		await stands(hers, "ready");
		await hers.send("only you");
		await until("it", () => texts(his).at(-1) === "only you");
		assert.ok(!(await opens(stand, thief.id, thief.keys)).includes("only you"));
	});

	it("a store put back to before the newest key is said, and goes on with a new one after Continue", async () => {
		const { stand, mac, laptop, ...open } = await together();
		let { his, hers } = open;
		const phone = device(stand, "kim", "Phone");
		const third = phone.line();
		await until("the ask", () => his.state.asking.length === 1);
		await his.allow(his.state.asking[0]!);
		await stands(third, "ready");
		const back = [[...stand.boxes], structuredClone(stand.lists)] as const;
		await his.takeOut(his.state.theirs.find(({ name }) => name === "Phone")!);
		await calm(his, hers);
		const thief = await phone.self();
		third.close();
		stand.lines.delete(third);
		stand.boxes = back[0];
		stand.lists = back[1];
		// Opened anew: a page that still has the key would put it back itself.
		for (const line of [his, hers]) line.close();
		stand.lines.clear();
		[his, hers] = [mac.line(), laptop.line()];
		await stands(his, "changed");
		await stands(hers, "changed");
		await his.accept();
		await hers.accept();
		await stands(his, "ready");
		await stands(hers, "ready");
		await his.send("after the backup");
		await until("it", () => texts(hers).at(-1) === "after the backup");
		// His device remembers whom it took out, whatever the store says.
		assert.ok(!(await opens(stand, thief.id, thief.keys)).includes("after the backup"));
	});

	it("a browser that starts over takes nobody's device for the contact's that it saw before it was let in", async () => {
		const { stand, his, hers } = await together();
		his.close();
		const eve = await intruder(stand, "Laptop");
		const real = [stand.lists[hostList("oleg")]!, stand.lists[guestList(THING)]!] as const;
		// What his new browser is shown while it asks: lists of someone else's.
		const row = eve.row(2);
		stand.lists[hostList("oleg")] = [eve.row(0)];
		stand.lists[guestList(THING)] = [{ ...row, letIn: await eve.lets(guestList(THING), row) }];
		const fresh = device(stand, "oleg", "New Mac");
		const { keys: _keys, ...asked } = await fresh.self();
		await fresh.wire.enter({ device: asked });
		const line = fresh.line();
		await stands(line, "asks");
		stand.lists[hostList("oleg")] = real[0];
		stand.lists[guestList(THING)] = [eve.row(1), ...real[1]];
		await begin({ ...fresh, over: true });
		await until("asks", () => line.state.asking.length === 2);
		await calm(line, hers);
		assert.equal(line.state.kind, "alone");
		assert.deepEqual(await eve.reads(), []);
	});

	it("a browser that was taken out comes back by the code, as another device", async () => {
		const { stand, mac, code, hers } = await together();
		const work = device(stand, "oleg", "Work");
		const helper = await useCode({ ...work, rows: own(stand), code });
		const line = work.line(helper);
		await stands(line, "ready");
		const old = (await work.self()).id;
		const macs = await mac.self();
		const row = own(stand).find(({ id }) => id === old)!;
		await markOwn({ ...mac, keys: macs.keys, by: macs.id, device: row, as: "takeOut" });
		await stands(line, "out");
		const again = await useCode({ ...work, rows: own(stand), code });
		assert.ok(again);
		assert.notEqual((await work.self()).id, old);
		const back = work.line(again);
		await stands(back, "ready");
		await back.send("back");
		await says(hers, "a secret", "back");
	});
});
