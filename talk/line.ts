// A device's side of a conversation: the keys it can open, what it reads and what it sends. No Pi here and no page: the
// server is a `Wire`, the browser's keeping a `Vault`, so node's tests run the same code on both sides of a real server.
//
// Keys. Every device that counts (devices.ts) has each conversation key sealed for it. A page seals the keys it has for
// every device that lacks them, his pages and hers alike. A message goes under the newest key if everyone who has that
// one counts; else the page makes the next, and only then: the server takes the first of two, and takes no message
// under a key that a device whose sign-in ended has.

import { decrypt, deviceId, encrypt, fromText, joined, open, random, seal, sealOf, toText, utf8 } from "./crypto.ts";
import { boxAbout, enterAbout } from "./devices.ts";
import { TEXT_MAX } from "./words.ts";

type By = "host" | "guest";
type Box = { readonly n: number; readonly device: string; readonly box: string };
/** A message as the server keeps it. */
export type Said = {
	readonly seq: number;
	readonly id: string;
	readonly at: number;
	readonly n: number;
	readonly by: By;
	readonly body: string;
};

/** What the server tells of a conversation, live (own.ts's `Conversation`). */
export type Seen = {
	readonly about: { readonly host: string };
	/** Those that count, of both. */
	readonly devices: readonly {
		readonly id: string;
		readonly by: By;
		readonly seal: string;
	}[];
	/** The new devices of both, also those that don't count any more. */
	readonly came: readonly { readonly by: By; readonly name: string; readonly at: number }[];
	readonly boxes: readonly Box[];
	readonly last: number;
};

/** What the server is asked. */
export type Wire = {
	readonly putKey: (args: { n: number; boxes: Box[] }) => Promise<boolean>;
	readonly putBoxes: (args: { boxes: Box[] }) => Promise<unknown>;
	readonly say: (
		args: Pick<Said, "id" | "n" | "body"> & { pictures: string[] },
		// `null`: not under the newest key, or a device that doesn't count has that one.
	) => Promise<{ readonly seq: number; readonly at: number } | null>;
	readonly page: (range: {
		before?: number;
		after?: number;
	}) => Promise<{ readonly rows: readonly Said[]; readonly more: boolean }>;
	readonly putPiece: (args: { picture: string; piece: number; of: number; bytes: Uint8Array }) => Promise<unknown>;
	readonly getPiece: (args: {
		picture: string;
		piece: number;
	}) => Promise<{ readonly bytes: Uint8Array; readonly of: number }>;
};

/** What a browser keeps: its keys, made at the first asking; `undefined`: it can't make or keep them. */
export type Vault = { readonly keys: () => Promise<CryptoKeyPair | undefined> };

/** This browser's device: its id, and what others seal for it with. */
export async function thisDevice(vault: Vault) {
	const keys = await vault.keys();
	if (keys === undefined) return undefined;
	const own = await sealOf(keys);
	return { id: await deviceId(own), seal: own, keys };
}

/** Makes this browser a device of the person's, `ask` being own.ts's `enter`; nothing for one that keeps no keys. */
export async function enter(
	vault: Vault,
	name: string,
	ask: (args: { seal: string; name: string; proof?: string }) => Promise<string | null>,
): Promise<void> {
	const self = await thisDevice(vault);
	if (self === undefined) return;
	const box = await ask({ seal: self.seal, name });
	if (box === null) return;
	const proof = toText(await open(self.keys, utf8(enterAbout(self.id)), fromText(box)));
	if ((await ask({ seal: self.seal, name, proof })) !== null) throw new Error("talk: the device could not come in");
}

type Self = NonNullable<Awaited<ReturnType<typeof thisDevice>>>;

export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
/** The same as own.ts's, which imports Pi. */
export const PICTURE_MAX = 10 * 1024 * 1024;
const PIECE = 384 * 1024;

export type Picture = { readonly id: string; readonly type: string; readonly width: number; readonly height: number };
export type NewPicture = Omit<Picture, "id"> & { readonly bytes: Uint8Array };

/** A message as this device shows it. */
export type Shown = {
	readonly seq: number;
	readonly id: string;
	readonly at: number;
	/** Said by the reader. */
	readonly mine: boolean;
	/** `locked`: this device has no key for it yet. `broken`: it doesn't open with its key. */
	readonly kind: "read" | "locked" | "broken";
	readonly text: string;
	readonly pictures: readonly Picture[];
	/** The key it is under, which its pictures are under too. */
	readonly n: number;
};

/** A message on its way. */
export type Sending = {
	readonly id: string;
	readonly at: number;
	readonly text: string;
	readonly pictures: readonly NewPicture[];
	readonly failed: boolean;
};

/**
 * Where the device stands: `unsupported` (the browser lacks the cryptography or keeps nothing), `waits` (it doesn't
 * count), `alone` (nothing was said, and the other has no device that counts yet), `ready`.
 */
type Standpoint = "loading" | "unsupported" | "waits" | "alone" | "ready";

/**
 * A conversation's messages on their way or not sent, for a page's life: they outlast the line they were written in, and
 * whichever is open shows them, and is tried by.
 */
export class Outbox {
	list: readonly Sending[] = [];
	/** They go one after the other, in the order they were written. */
	sent: Promise<void> = Promise.resolve();
	/** The lines open now, the newest last. */
	readonly lines = new Set<Line>();
}

/** A device that came after its person's first: when it first counted. */
export type Came = { readonly name: string; readonly at: number; readonly mine: boolean };

export type LineState = {
	readonly kind: Standpoint;
	readonly messages: readonly Shown[];
	readonly sending: readonly Sending[];
	/** Whether there are older messages than `messages`. */
	readonly older: boolean;
	/** New devices of both, since the oldest of `messages`. */
	readonly came: readonly Came[];
};

const START: LineState = { kind: "loading", messages: [], sending: [], older: false, came: [] };

const messageAbout = (thing: string, { n, id, by }: Pick<Said, "n" | "id" | "by">) =>
	`talk/1|message|${thing}|${n}|${id}|${by}`;
const pictureAbout = (thing: string, n: number, id: string) => `talk/1|picture|${thing}|${n}|${id}`;

export class Line {
	readonly #thing: string;
	readonly #me: string;
	readonly #vault: Vault;
	readonly #wire: Wire;
	readonly #reads: boolean;
	readonly #changed: () => void;
	readonly #report: (error: unknown) => void;
	#state = START;
	#seen: Seen | undefined;
	#self: Self | undefined;
	#closed = false;
	#turning: Promise<void> | undefined;
	#again = false;
	#failures = 0;
	#later: ReturnType<typeof setTimeout> | undefined;
	/** How often what the server showed was dealt with, and who waits for the next time. */
	#turns = 0;
	#turned: (() => void)[] = [];
	#rows: Said[] = [];
	#shown = new Map<number, Shown>();
	#more = false;
	#loaded = false;
	readonly #out: Outbox;
	readonly #keys = new Map<number, Uint8Array>();
	/** The key made here last, until the server shows it. */
	#made: readonly Box[] = [];

	constructor(args: {
		readonly thing: string;
		readonly me: string;
		readonly vault: Vault;
		readonly wire: Wire;
		/** Whether it reads messages; one that only seals missing keys doesn't. */
		readonly reads?: boolean;
		/** What the lines of this conversation on this page send from. */
		readonly outbox?: Outbox;
		readonly onChange?: () => void;
		readonly onError?: (error: unknown) => void;
	}) {
		this.#thing = args.thing;
		this.#me = args.me;
		this.#vault = args.vault;
		this.#wire = args.wire;
		this.#reads = args.reads ?? true;
		this.#out = args.outbox ?? new Outbox();
		this.#out.lines.add(this);
		this.#changed = args.onChange ?? (() => {});
		this.#report = args.onError ?? (() => {});
	}

	get state(): LineState {
		return this.#state;
	}

	/** Takes what the server shows now. */
	see(seen: Seen): void {
		this.#seen = seen;
		void this.#turn();
	}

	/** Once everything seen so far is dealt with. */
	async settled(): Promise<void> {
		while (this.#turning !== undefined) await this.#turning;
	}

	close(): void {
		this.#closed = true;
		this.#out.lines.delete(this);
		clearTimeout(this.#later);
	}

	#turn(): Promise<void> {
		this.#again = true;
		this.#turning ??= (async () => {
			try {
				while (this.#again && !this.#closed) {
					this.#again = false;
					await this.#once(this.#seen!);
					this.#failures = 0;
				}
			} catch (error) {
				// Tried again after a while, or with the next change; what is shown stays.
				this.#report(error);
				const wait = Math.min(60_000, 1000 * 2 ** this.#failures++);
				clearTimeout(this.#later);
				if (!this.#closed) this.#later = setTimeout(() => void this.#turn(), wait);
			} finally {
				this.#turning = undefined;
				this.#turns++;
				for (const turned of this.#turned.splice(0)) turned();
			}
		})();
		return this.#turning;
	}

	#set(change: Partial<LineState>): void {
		if (this.#closed) return;
		this.#state = { ...this.#state, ...change };
		this.#changed();
	}

	async #once(seen: Seen): Promise<void> {
		this.#self ??= await thisDevice(this.#vault);
		const self = this.#self;
		if (self === undefined) return this.#set({ kind: "unsupported" });
		const mine = this.#mine(seen);
		if (!seen.devices.some(({ id, by }) => id === self.id && by === mine)) return this.#set({ kind: "waits" });
		await this.#openKeys(seen, self);
		if (this.#reads) await this.#read(seen);
		const isAlone = seen.last === 0 && !seen.devices.some(({ by }) => by !== mine);
		this.#set({
			...{ kind: isAlone ? "alone" : "ready", messages: this.#list(), older: this.#more },
			...{ sending: this.#out.list, came: this.#came() },
		});
		await this.#mend(seen);
	}

	#mine({ about }: Seen): By {
		return about.host === this.#me ? "host" : "guest";
	}

	// --- keys ----------------------------------------------------------------------------------------------------------

	/** Opens every key sealed for this device that it has not opened yet. */
	async #openKeys({ boxes }: Seen, { id, keys }: Self): Promise<void> {
		for (const { n, device, box } of boxes) {
			if (device !== id || this.#keys.has(n)) continue;
			const key = await open(keys, utf8(boxAbout(this.#thing, n, id)), fromText(box)).catch(() => undefined);
			if (key !== undefined) this.#keys.set(n, key);
		}
	}

	async #box(n: number, key: Uint8Array, device: Seen["devices"][number]): Promise<Box> {
		const about = utf8(boxAbout(this.#thing, n, device.id));
		return { n, device: device.id, box: toText(await seal(fromText(device.seal), about, key)) };
	}

	/** Seals the keys this device has for every device that counts and lacks one. */
	async #mend({ boxes, devices }: Seen): Promise<void> {
		const has = new Set(boxes.map(({ n, device }) => `${n} ${device}`));
		const there = new Set(boxes.map(({ n }) => n));
		const made: Box[] = [];
		for (const device of devices)
			for (const [n, key] of this.#keys)
				if (there.has(n) && !has.has(`${n} ${device.id}`)) made.push(await this.#box(n, key, device));
		for (let at = 0; at < made.length; at += 200) await this.#wire.putBoxes({ boxes: made.slice(at, at + 200) });
	}

	/** Whether everyone who has key `n` counts, as the server shows it now. */
	#isGood(n: number): boolean {
		const { boxes, devices } = this.#seen!;
		const counts = new Set(devices.map(({ id }) => id));
		return [...boxes, ...this.#made].every((box) => box.n !== n || counts.has(box.device));
	}

	/** The key to write under, made if there is none (the file's head); `undefined`: another page was first. */
	async #writing({ boxes, devices }: Seen): Promise<{ readonly n: number; readonly key: Uint8Array } | undefined> {
		const newest = [...boxes, ...this.#made].reduce((most, { n }) => Math.max(most, n), 0);
		const there = this.#keys.get(newest);
		if (there !== undefined && this.#isGood(newest)) return { n: newest, key: there };
		const [n, key] = [newest + 1, random(32)];
		const made: Box[] = [];
		for (const device of devices) made.push(await this.#box(n, key, device));
		if (!(await this.#wire.putKey({ n, boxes: made }))) {
			this.#made = [];
			return undefined;
		}
		this.#keys.set(n, key);
		this.#made = made;
		return { n, key };
	}

	// --- messages ------------------------------------------------------------------------------------------------------

	#list(): Shown[] {
		return this.#rows.flatMap(({ seq }) => this.#shown.get(seq) ?? []);
	}

	#came(): Came[] {
		const since = this.#more ? (this.#rows[0]?.at ?? 0) : 0;
		const mine = this.#mine(this.#seen!);
		return this.#seen!.came.filter(({ at }) => at >= since).map(({ name, at, by }) => ({
			name,
			at,
			mine: by === mine,
		}));
	}

	/** Fetches what is new and opens what can be opened now. */
	async #read(seen: Seen): Promise<void> {
		if (!this.#loaded) {
			const { rows, more } = await this.#wire.page({});
			this.#rows = [...rows];
			this.#more = more;
			this.#loaded = true;
		}
		while ((this.#rows.at(-1)?.seq ?? 0) < seen.last) {
			const { rows } = await this.#wire.page({ after: this.#rows.at(-1)?.seq ?? 0 });
			if (rows.length === 0) break;
			this.#rows.push(...rows);
		}
		await this.#openRows();
	}

	async #openRows(): Promise<void> {
		for (const row of this.#rows)
			if ((this.#shown.get(row.seq)?.kind ?? "locked") === "locked")
				this.#shown.set(row.seq, await this.#openRow(row));
		const there = new Set(this.#rows.map(({ id }) => id));
		if (this.#out.list.some(({ id }) => there.has(id))) this.#put(this.#out.list.filter(({ id }) => !there.has(id)));
	}

	async #openRow(row: Said): Promise<Shown> {
		const { seq, id, at, n, by } = row;
		const shown = { seq, id, at, n, mine: by === this.#mine(this.#seen!), text: "", pictures: [] };
		const key = this.#keys.get(n);
		if (key === undefined) return { ...shown, kind: "locked" };
		try {
			const plain = await decrypt(key, messageAbout(this.#thing, row), fromText(row.body));
			const { text, pictures } = JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>;
			return { ...shown, kind: "read", text: String(text ?? ""), pictures: picturesOf(pictures) };
		} catch {
			return { ...shown, kind: "broken" };
		}
	}

	/** Loads the page of messages before those there are. */
	async older(): Promise<void> {
		const first = this.#rows[0]?.seq;
		if (!this.#more || first === undefined) return;
		const { rows, more } = await this.#wire.page({ before: first });
		// Pressed twice: the same page, once.
		if (this.#rows[0]?.seq !== first) return;
		this.#rows = [...rows, ...this.#rows];
		this.#more = more;
		await this.#openRows();
		this.#set({ messages: this.#list(), older: more, came: this.#came() });
	}

	/** Sends a message; resolves once it is there or failed (then it stays in `sending`, for `again`). */
	async send(text: string, pictures: readonly NewPicture[] = []): Promise<void> {
		if (text.length > TEXT_MAX) throw new Error("talk: the message is too long");
		if (pictures.some(({ bytes }) => bytes.length > PICTURE_MAX)) throw new Error("talk: a picture is too large");
		const sending: Sending = { id: crypto.randomUUID(), at: Date.now(), text, pictures, failed: false };
		this.#put([...this.#out.list, sending]);
		await this.#inTurn(sending);
	}

	/** Sends one that failed again, or drops it. */
	async again(id: string, drop = false): Promise<void> {
		const found = this.#out.list.find((each) => each.id === id && each.failed);
		if (found === undefined) return;
		if (drop) this.#put(this.#out.list.filter((each) => each !== found));
		else this.#mark(id, false);
		if (!drop) await this.#inTurn(found);
	}

	#mark(id: string, failed: boolean): void {
		this.#put(this.#out.list.map((each) => (each.id === id ? { ...each, failed } : each)));
	}

	/** `list` is on its way or not sent from now on, as every open line shows. */
	#put(list: readonly Sending[]): void {
		this.#out.list = list;
		for (const line of this.#out.lines) line.#set({ sending: list });
	}

	#inTurn(sending: Sending): Promise<void> {
		this.#out.sent = this.#out.sent.then(() => this.#post(sending));
		return this.#out.sent;
	}

	async #post({ id, text, pictures }: Sending): Promise<void> {
		try {
			// Refused: another page made a key first, or a sign-in ended while a picture went up. Sealed anew.
			for (let tries = 0; tries < 4; tries++) {
				// By the line open now: one that was left hears nothing new.
				const line = [...this.#out.lines].at(-1) ?? this;
				await line.settled();
				const turns = line.#turns;
				if (await line.#say(id, text, pictures)) {
					// With none open no row comes to take its place.
					if (this.#out.lines.size === 0) this.#put(this.#out.list.filter((each) => each.id !== id));
					return;
				}
				await line.#next(turns);
			}
		} catch {
			// The row says so.
		}
		this.#mark(id, true);
	}

	/** Sends the message under the newest key; `false`: the server shows something else by now. */
	async #say(id: string, text: string, pictures: readonly NewPicture[]): Promise<boolean> {
		const seen = this.#seen;
		const writing = this.#state.kind === "ready" && seen !== undefined ? await this.#writing(seen) : undefined;
		if (seen === undefined || writing === undefined) return false;
		const { n, key } = writing;
		const named: Picture[] = [];
		for (const picture of pictures) {
			const put = await this.#putPicture(n, key, picture);
			if (put === undefined) return false;
			named.push(put);
		}
		const about = messageAbout(this.#thing, { n, id, by: this.#mine(seen) });
		const body = toText(await encrypt(key, about, utf8(JSON.stringify({ text, pictures: named }))));
		// Shown as the row it is once the server tells it; until then it stays among those on their way.
		return (await this.#wire.say({ id, n, body, pictures: named.map((each) => each.id) })) !== null;
	}

	/** Once the server showed something new since `turns` and it was dealt with, or after a while. */
	#next(turns: number): Promise<void> {
		if (this.#turns > turns) return Promise.resolve();
		return new Promise((resolve) => {
			const late = setTimeout(resolve, 2000);
			this.#turned.push(() => {
				clearTimeout(late);
				resolve();
			});
		});
	}

	/** `undefined`: a sign-in ended meanwhile, and what is left of the picture doesn't go under its key. */
	async #putPicture(n: number, key: Uint8Array, { bytes, ...about }: NewPicture): Promise<Picture | undefined> {
		const id = crypto.randomUUID();
		const sealed = await encrypt(key, pictureAbout(this.#thing, n, id), bytes);
		const of = Math.ceil(sealed.length / PIECE);
		for (let piece = 0; piece < of; piece++) {
			if (!this.#isGood(n)) return undefined;
			await this.#wire.putPiece({ picture: id, piece, of, bytes: sealed.slice(piece * PIECE, (piece + 1) * PIECE) });
		}
		return { id, ...about };
	}

	/** A picture of a message that is read. */
	async picture(message: Pick<Shown, "n">, { id }: Pick<Picture, "id">): Promise<Uint8Array> {
		const key = this.#keys.get(message.n);
		if (key === undefined) throw new Error("talk: no key for the picture");
		const first = await this.#wire.getPiece({ picture: id, piece: 0 });
		const parts = [first.bytes];
		for (let piece = 1; piece < first.of; piece++)
			parts.push((await this.#wire.getPiece({ picture: id, piece })).bytes);
		return decrypt(key, pictureAbout(this.#thing, message.n, id), joined(...parts));
	}
}

/** The pictures a message names, those that can be shown. */
function picturesOf(value: unknown): Picture[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((each: Partial<Picture> | null) => {
		const { id, type, width, height } = each ?? {};
		if (typeof id !== "string" || !(PICTURE_TYPES as readonly unknown[]).includes(type)) return [];
		const size = (side: unknown) => (typeof side === "number" && side > 0 && side < 100_000 ? Math.round(side) : 1);
		return [{ id, type: type as string, width: size(width), height: size(height) }];
	});
}
