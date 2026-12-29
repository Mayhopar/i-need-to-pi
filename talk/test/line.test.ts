// A conversation's pages (line.ts) with a stand-in for the server, honest, that a test can be in between of.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decrypt, deviceId, fromText, newKeys, open, sealOf, utf8 } from "../crypto.ts";
import { boxAbout, counting, type Device } from "../devices.ts";
import { Line, type NewPicture, Outbox, type Said, type Seen, type Wire } from "../line.ts";
import { texts } from "./kit.ts";

const THING = "t1";
type Box = Seen["boxes"][number];
type Stored = { -readonly [K in keyof Said]: Said[K] };

/** The server's side: what it keeps, open to a test, and what it answers. */
class Stand {
	devices: Device[] = [];
	signIns = new Set<string>();
	boxes: Box[] = [];
	rows: Stored[] = [];
	pieces = new Map<string, { bytes: Uint8Array; of: number }>();
	/** What the pages were told, by whose sign-in it is. */
	pages = new Map<Line, string>();
	/** Asked before a call is answered: a test's way to be in between. */
	before: (call: string) => Promise<void> | void = () => {};

	counted = () => counting(this.devices, this.signIns);
	newest = () => Math.max(0, ...this.boxes.map(({ n }) => n));
	seen(signIn: string): Seen {
		const counted = this.counted();
		const isIn = counted.some((device) => device.signIn === signIn);
		const by = (person: string) => (person === "oleg" ? ("host" as const) : ("guest" as const));
		const devices = counted.map(({ id, person, seal }) => ({ id, seal, by: by(person) }));
		const came = this.devices
			.filter(({ id, person }) => this.devices.find((device) => device.person === person)?.id !== id)
			.map(({ person, name, since }) => ({ name, at: since, by: by(person) }));
		return {
			about: { host: "oleg" },
			devices: isIn ? devices : [],
			came,
			boxes: isIn ? [...this.boxes] : [],
			last: this.rows.length,
		};
	}
	tell(): void {
		for (const [line, signIn] of this.pages) line.see(this.seen(signIn));
	}
	/** Ends a sign-in: its page hears nothing more. */
	end(signIn: string): void {
		this.signIns.delete(signIn);
		for (const [line, its] of this.pages)
			if (its === signIn) {
				line.close();
				this.pages.delete(line);
			}
		this.tell();
	}
	wire(person: string): Wire {
		const isFor = (boxes: readonly Box[]) =>
			boxes.every(({ device }) => this.counted().some(({ id }) => id === device));
		return {
			putKey: async ({ n, boxes }) => {
				await this.before("putKey");
				if (n !== this.newest() + 1 || !isFor(boxes)) return false;
				this.boxes.push(...boxes);
				this.tell();
				return true;
			},
			putBoxes: async ({ boxes }) => {
				for (const box of boxes)
					if (isFor([box]) && !this.boxes.some(({ n, device }) => n === box.n && device === box.device))
						this.boxes.push(box);
				this.tell();
			},
			say: async ({ pictures: _pictures, ...message }) => {
				await this.before("say");
				const { n } = message;
				if (n !== this.newest() || !isFor(this.boxes.filter((box) => box.n === n))) return null;
				const [seq, at] = [this.rows.length + 1, Date.now()];
				this.rows.push({ ...message, seq, at, by: person === "oleg" ? "host" : "guest" });
				this.tell();
				return { seq, at };
			},
			page: async ({ after = 0 }) => ({ rows: this.rows.filter(({ seq }) => seq > after), more: false }),
			putPiece: async ({ picture, piece, of, bytes }) => {
				await this.before("putPiece");
				this.pieces.set(`${picture} ${piece}`, { bytes, of });
			},
			getPiece: async ({ picture, piece }) => this.pieces.get(`${picture} ${piece}`)!,
		};
	}

	/** A browser of `person`'s signed in by the account, with the conversation open. */
	async browser(person: string, name: string) {
		const keys = await newKeys();
		const seal = await sealOf(keys);
		const [id, signIn] = [await deviceId(seal), `${person} ${name}`];
		this.signIns.add(signIn);
		const at = this.devices.length + 1;
		const given = { signIn, provider: "radius", allowed: false, asked: 0 };
		this.devices.push({ id, person, seal, name, at, since: at, ...given });
		const outbox = new Outbox();
		const open = () => {
			const line = new Line({
				thing: THING,
				me: person,
				vault: { keys: async () => keys },
				wire: this.wire(person),
				outbox,
			});
			this.pages.set(line, signIn);
			this.tell();
			return line;
		};
		const line = open();
		const close = () => {
			line.close();
			this.pages.delete(line);
		};
		return { id, keys, signIn, line, open, close, reads: () => this.opens(id, keys) };
	}
	/** What device `id` can open of all the server has. */
	async opens(id: string, keys: CryptoKeyPair): Promise<string[]> {
		const read: string[] = [];
		for (const { n, box } of this.boxes.filter(({ device }) => device === id)) {
			const key = await open(keys, utf8(boxAbout(THING, n, id)), fromText(box));
			for (const row of this.rows.filter((each) => each.n === n)) {
				const about = `talk/1|message|${THING}|${n}|${row.id}|${row.by}`;
				read.push(JSON.parse(new TextDecoder().decode(await decrypt(key, about, fromText(row.body)))).text);
			}
		}
		return read;
	}
}

async function until(what: string, check: () => boolean): Promise<void> {
	const end = Date.now() + 20_000;
	while (!check()) {
		if (Date.now() > end) assert.fail(`waited for ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}
const stands = (line: Line, kind: Line["state"]["kind"]) => until(kind, () => line.state.kind === kind);
const says = (line: Line, ...wanted: string[]) =>
	until(`${wanted}, not ${texts(line)}`, () => texts(line).join() === wanted.join());
/** Lets everything the pages do in answer to a change happen. */
const calm = async (...lines: Line[]) => {
	for (let round = 0; round < 5; round++) {
		await new Promise((resolve) => setTimeout(resolve, 20));
		for (const line of lines) await line.settled();
	}
};
const PICTURE: NewPicture = { type: "image/png", width: 1, height: 1, bytes: utf8("a picture of a whiteboard") };

/** Oleg's Mac and Kim's laptop, in the conversation. */
async function together() {
	const stand = new Stand();
	const mac = await stand.browser("oleg", "Mac");
	const laptop = await stand.browser("kim", "Laptop");
	await stands(mac.line, "ready");
	await stands(laptop.line, "ready");
	return { stand, mac, laptop };
}

describe("a conversation's pages", { concurrency: 4 }, () => {
	it("two people write and read, and what the server keeps says nothing of it", async () => {
		const { stand, mac, laptop } = await together();
		await laptop.line.send("the secret plan");
		await mac.line.send("noted", [PICTURE]);
		for (const { line } of [mac, laptop]) await says(line, "the secret plan", "noted");
		assert.deepEqual(
			mac.line.state.messages.map(({ mine }) => mine),
			[false, true],
		);
		const [, noted] = laptop.line.state.messages;
		assert.deepEqual(await laptop.line.picture(noted!, noted!.pictures[0]!), PICTURE.bytes);
		const pieces = [...stand.pieces.values()].map(({ bytes }) => Buffer.from(bytes).toString("latin1"));
		const bodies = stand.rows.map(({ body }) => Buffer.from(body, "base64url").toString("latin1"));
		const kept = JSON.stringify([stand.rows, stand.boxes, stand.devices, pieces, bodies]);
		assert.doesNotMatch(kept, /secret|plan|noted|whiteboard|image/);
	});

	it("a new device reads what comes at once, and the old messages once a device that has the key is open, his or hers", async () => {
		for (const helper of ["mac", "laptop"] as const) {
			const { stand, mac, laptop } = await together();
			await laptop.line.send("old");
			await says(mac.line, "old");
			mac.close();
			laptop.close();
			const phone = await stand.browser("oleg", "Phone");
			await says(phone.line, "locked");
			await phone.line.send("new");
			await says(phone.line, "locked", "new");
			const opened = { mac, laptop }[helper].open();
			await says(phone.line, "old", "new");
			await says(opened, "old", "new");
			const names = (line: Line) => line.state.came.map(({ name, mine }) => `${name} ${mine}`);
			assert.deepEqual([names(phone.line), names(opened)], [["Phone true"], [`Phone ${helper === "mac"}`]]);
		}
	});

	it("a device whose sign-in ended reads nothing written afterwards", async () => {
		const { stand, mac, laptop } = await together();
		const phone = await stand.browser("kim", "Phone");
		await laptop.line.send("before");
		await says(phone.line, "before");
		stand.end(phone.signIn);
		await mac.line.send("after");
		await laptop.line.send("after that");
		await says(mac.line, "before", "after", "after that");
		await says(laptop.line, "before", "after", "after that");
		assert.deepEqual(await phone.reads(), ["before"]);
		await calm(mac.line, laptop.line);
		assert.deepEqual(await phone.reads(), ["before"]);
	});

	it("a message on its way as a sign-in ends goes out under a new key", async () => {
		for (const [at, pictures] of [
			["say", []],
			["putPiece", [PICTURE]],
		] as const) {
			const { stand, mac, laptop } = await together();
			const phone = await stand.browser("kim", "Phone");
			await laptop.line.send("before");
			await says(phone.line, "before");
			stand.before = (call) => {
				if (call !== at) return;
				stand.before = () => {};
				stand.end(phone.signIn);
			};
			await mac.line.send("on its way", pictures);
			await says(laptop.line, "before", "on its way");
			assert.deepEqual(mac.line.state.sending, []);
			assert.deepEqual(await phone.reads(), ["before"]);
			const [, message] = laptop.line.state.messages;
			for (const picture of message!.pictures)
				assert.deepEqual(await laptop.line.picture(message!, picture), PICTURE.bytes);
		}
	});

	it("two pages making a key at once end up with one", async () => {
		const { stand, mac, laptop } = await together();
		// Both are at it before either is answered.
		let asked = 0;
		const both = Promise.withResolvers<void>();
		stand.before = (call) => {
			if (call !== "putKey") return;
			if (++asked === 2) both.resolve();
			return both.promise;
		};
		await Promise.all([mac.line.send("a"), laptop.line.send("b")]);
		for (const { line } of [mac, laptop])
			await until("both messages", () => [...texts(line)].sort().join() === "a,b");
		assert.equal(stand.newest(), 1);
		assert.equal(stand.boxes.length, 2);
	});

	it("a changed message is said to be broken, not left out", async () => {
		const { stand, mac, laptop } = await together();
		for (const text of ["one", "two", "three"]) await laptop.line.send(text);
		await says(mac.line, "one", "two", "three");
		const [one, two] = stand.rows;
		one!.body = `${one!.body.slice(0, -2)}${one!.body.endsWith("AA") ? "BB" : "AA"}`;
		// Said to be the other's.
		two!.by = "host";
		await says(mac.open(), "broken", "broken", "three");
	});

	it("a key is made only when something is sent", async () => {
		const { stand, mac, laptop } = await together();
		await calm(mac.line, laptop.line);
		assert.deepEqual(stand.boxes, []);
		await mac.line.send("one");
		assert.equal(stand.newest(), 1);
		const phone = await stand.browser("kim", "Phone");
		await says(phone.line, "one");
		stand.end(phone.signIn);
		await calm(mac.line, laptop.line);
		assert.equal(stand.newest(), 1);
		await laptop.line.send("two");
		await mac.line.send("three");
		assert.equal(stand.newest(), 2);
	});

	it("a message on its way as the conversation is left goes out by the line opened next", async () => {
		const { stand, mac, laptop } = await together();
		const gate = Promise.withResolvers<void>();
		stand.before = (call) => (call === "putKey" ? gate.promise : undefined);
		const sent = mac.line.send("mine");
		await calm();
		mac.close();
		// A key was made meanwhile, which the line that was left knows nothing of.
		stand.before = () => {};
		await laptop.line.send("hers");
		const back = mac.open();
		await says(back, "hers");
		assert.deepEqual(
			back.state.sending.map(({ text, failed }) => [text, failed]),
			[["mine", false]],
		);
		gate.resolve();
		await sent;
		await says(back, "hers", "mine");
		await says(laptop.line, "hers", "mine");
		assert.deepEqual(back.state.sending, []);
	});

	it("a message that can't go stays, and goes once it is tried again", async () => {
		const { stand, mac, laptop } = await together();
		stand.before = () => {
			throw new Error("no server");
		};
		await mac.line.send("later");
		assert.deepEqual([mac.line.state.sending[0]?.failed, stand.rows.length], [true, 0]);
		stand.before = () => {};
		await mac.line.again(mac.line.state.sending[0]!.id);
		await says(laptop.line, "later");
		assert.deepEqual(mac.line.state.sending, []);
	});
});
