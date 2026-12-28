// A device's side of a conversation: which devices it goes by, the keys it can open, what it reads and what it sends.
// No Pi here and no page: the server is a `Wire`, the browser's keeping a `Vault`, so node's tests run the same code on
// both sides of a real server. It believes no row it can't check (devices.ts) and says so instead of leaving it out.
//
// Keys. Every device that is in has each conversation key sealed for it and signed by the one who sealed it; a box that
// isn't counts for nothing. The first key is made by whichever side's device first sees both sides there; the server
// takes the first of two. The host's devices seal keys that are missing (a device just let in). A new key is due once
// the newest is held by anyone who is not in, can't be opened here, or, after the host started over, is no device's of
// theirs; nothing is sent while one is due.

import {
	cardOf,
	checked,
	decrypt,
	deviceId,
	encrypt,
	fromText,
	type Keys,
	keysOfCode,
	newCode,
	open,
	random,
	seal,
	signed,
	toText,
	utf8,
} from "./crypto.ts";
import {
	boxAbout,
	boxStatement,
	codeOf,
	type Device,
	guestDevices,
	guestList,
	hostDevices,
	hostList,
	type Known,
	lettingIn,
	numberOf,
	rooting,
	rootOf,
	type Signature,
	type Standing,
	takingOut,
} from "./devices.ts";
import { TEXT_MAX } from "./words.ts";

type NewDevice = Pick<Device, "id" | "sign" | "seal" | "name" | "kind" | "root">;
type Box = { readonly n: number; readonly device: string; readonly box: string } & Signature;
type Marked = { readonly device: string } & Signature;
/** A message as the server keeps it. */
export type Said = {
	readonly seq: number;
	readonly id: string;
	readonly at: number;
	readonly n: number;
	readonly device: string;
	readonly body: string;
	readonly signature: string;
};

/** What the server tells of a conversation, live (own.ts's `Conversation`). */
export type Seen = {
	readonly about: {
		readonly host: string;
		readonly guest?: string | undefined;
		readonly names: { readonly host: string; readonly guest: string };
	};
	readonly devices: { readonly host: readonly Device[]; readonly guest: readonly Device[] };
	readonly boxes: readonly Box[];
	readonly last: number;
};

/** What the server is asked. */
export type Wire = {
	readonly enter: (args: { device: NewDevice }) => Promise<unknown>;
	readonly let: (args: Marked) => Promise<unknown>;
	readonly takeOut: (args: Marked) => Promise<unknown>;
	readonly refuse: (args: { device: string }) => Promise<unknown>;
	readonly putKey: (args: { n: number; boxes: Box[] }) => Promise<boolean>;
	readonly putBoxes: (args: { boxes: Box[] }) => Promise<unknown>;
	readonly say: (
		args: Omit<Said, "seq" | "at"> & { pictures: string[] },
		// `null`: not under the newest key, or one a taken out device has.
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

/** What a browser keeps: the device's keys, and what it has seen of others. */
export type Vault = {
	/** The device's own keys, made at the first asking; `undefined`: this browser can't make or keep them. */
	readonly keys: () => Promise<Keys | undefined>;
	/** New keys in place of those: another device, to everyone. */
	readonly renew: () => Promise<Keys | undefined>;
	readonly recall: (name: string) => Promise<string | undefined>;
	readonly remember: (name: string, value: string | undefined) => Promise<void>;
};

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
	/** When it was sent, by the sender's own clock and under their signature; for one not read, as the server says. */
	readonly at: number;
	/** The server shows it at another time than it was sent. */
	readonly moved: boolean;
	/** Said from one of the reader's own devices, as its signature says; `undefined`: not known. */
	readonly mine: boolean | undefined;
	/** `unchecked`: its signature is nobody's here, or it was changed. `locked`: from before this device could read. */
	readonly kind: "read" | "unchecked" | "locked";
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
 * Where the device stands: `unsupported` (the browser lacks the cryptography or keeps nothing), `asks` (the host has to
 * let it in), `confirm` (let in, after it asked: only a person knows whether they pressed Allow), `refused`, `out` (taken out), `alone` (the other has no device yet), `changed` (the devices known before
 * are not there any more: the host started over, or the server shows another list), `swapped` (it is another two people's
 * now, which only a change on the server does), `ready`.
 */
export type Standpoint =
	| "loading"
	| "unsupported"
	| "asks"
	| "confirm"
	| "refused"
	| "out"
	| "alone"
	| "changed"
	| "swapped"
	| "ready";

/** A device that asks, and the number it shows if both see the same. */
export type Asking = Device & { readonly number: string };

export type LineState = {
	readonly kind: Standpoint;
	readonly messages: readonly Shown[];
	readonly sending: readonly Sending[];
	/** Whether there are older messages than `messages`. */
	readonly older: boolean;
	/** The guest's devices that ask to be let in; for the host. */
	readonly asking: readonly Asking[];
	/** Those the host said were not theirs, who may think again. */
	readonly refused: readonly Asking[];
	/** The other's devices that are in, and the reader's own. */
	readonly theirs: readonly Device[];
	readonly yours: readonly Device[];
	/** While no device of the host's let this one in: the number to compare, and the guest's devices there before it. */
	readonly number: string | undefined;
	readonly before: readonly Device[];
	/** The short code, once both sides have a device. */
	readonly digits: string | undefined;
};

const START: LineState = {
	kind: "loading",
	messages: [],
	sending: [],
	older: false,
	asking: [],
	refused: [],
	theirs: [],
	yours: [],
	number: undefined,
	before: [],
	digits: undefined,
};

const messageAbout = (thing: string, { n, device, id }: Pick<Said, "n" | "device" | "id">) =>
	`talk/1|message|${thing}|${n}|${device}|${id}`;
/** More than this between the sender's clock and the server's, and the message says when it was sent. */
const MOVED_MS = 10 * 60 * 1000;
const pictureAbout = (thing: string, n: number, id: string) => `talk/1|picture|${thing}|${n}|${id}`;

const known = async (vault: Vault, list: string): Promise<Known> => ({
	first: await vault.recall(`first:${list}`),
	out: JSON.parse((await vault.recall(`out:${list}`)) ?? "[]") as string[],
});

/** Keeps what `standing` showed, to hold it against a later one. */
async function learn(vault: Vault, list: string, before: Known, standing: Standing): Promise<void> {
	if (standing.broken) return;
	if (before.first === undefined && standing.first !== undefined)
		await vault.remember(`first:${list}`, standing.first.id);
	const out = [...new Set([...(before.out ?? []), ...standing.out.map(({ id }) => id)])];
	if (out.length > (before.out?.length ?? 0)) await vault.remember(`out:${list}`, JSON.stringify(out));
}

/**
 * Notes that this device asked to be let into `list`. The list it is let in by is the server's word to a device that
 * knows none of it yet: until the person says that it was allowed, with its number, it reads and writes nothing.
 */
export const noteAsked = (vault: Vault, list: string): Promise<void> => vault.remember(`asked:${list}`, "1");
/** Whether this device still waits for the person's word. */
export const isAsked = async (vault: Vault, list: string): Promise<boolean> =>
	(await vault.recall(`asked:${list}`)) !== undefined;
/** The person's word that this device was allowed. */
export const noteAllowed = (vault: Vault, list: string): Promise<void> => vault.remember(`asked:${list}`, undefined);

/** This browser's device, as it asks to be let in. */
export async function thisDevice(
	vault: Vault,
	name: string,
): Promise<(NewDevice & { readonly keys: Keys }) | undefined> {
	const keys = await vault.keys();
	if (keys === undefined) return undefined;
	const card = await cardOf(keys);
	return { ...card, id: await deviceId(card), name, kind: "browser", keys };
}

const sentOf = ({ id, sign, seal: sealing, name, kind }: NewDevice): NewDevice => ({
	...{ id, sign, name, kind },
	seal: sealing,
});

/** Notes that this browser made `thing`'s contact: it, once, takes the first device that joins for theirs. */
export const noteAdded = (vault: Vault, thing: string): Promise<void> => vault.remember(`added:${thing}`, "1");

// --- the host's own devices ------------------------------------------------------------------------------------------

/** What the server is asked about the person's own list (own.ts's `Contacts`). */
export type OwnWire = {
	readonly enter: (args: { device: NewDevice; letIn?: Signature }) => Promise<unknown>;
	readonly let: (args: Marked) => Promise<unknown>;
	readonly takeOut: (args: Marked) => Promise<unknown>;
	readonly startOver: (args: { device: NewDevice }) => Promise<unknown>;
};

/** How the person's own devices stand for this one, and what it learns from it. */
export async function ownStanding(vault: Vault, person: string, rows: readonly Device[]): Promise<Standing> {
	const list = hostList(person);
	const before = await known(vault, list);
	const standing = await hostDevices(person, rows, before);
	await learn(vault, list, before, standing);
	return standing;
}

/**
 * Begins the person's own list with this device and a recovery code (`over`: anew, what was there forgotten). Answers
 * the code, which nothing keeps.
 */
export async function begin(args: {
	readonly vault: Vault;
	readonly wire: OwnWire;
	readonly person: string;
	readonly name: string;
	readonly over?: boolean;
}): Promise<string> {
	const { vault, wire, person, name, over = false } = args;
	// Over: another device to everyone, so nobody takes the new list for the old one.
	if (over) await vault.renew();
	const device = await thisDevice(vault, name);
	if (device === undefined) throw new Error("talk: this browser keeps no keys");
	const list = hostList(person);
	if (over) {
		await vault.remember(`first:${list}`, undefined);
		await vault.remember(`out:${list}`, undefined);
		await wire.startOver({ device: sentOf(device) });
	} else await wire.enter({ device: sentOf(device) });
	await vault.remember(`first:${list}`, device.id);
	await noteAllowed(vault, list);
	return addCode({ ...args, keys: device.keys, by: device.id, first: device.id });
}

/** A new recovery code, let in by this device; `first`: the first device of the list, which it signs. */
export async function addCode(args: {
	readonly wire: Pick<OwnWire, "enter">;
	readonly person: string;
	readonly keys: Keys;
	readonly by: string;
	readonly first: string;
}): Promise<string> {
	const code = newCode();
	const pair = (await keysOfCode(code))!;
	const card = await cardOf(pair);
	const list = hostList(args.person);
	const root = await signed(pair, rooting(list, args.first));
	const device: NewDevice = { ...card, id: await deviceId(card), name: "Recovery code", kind: "code", root };
	const signature = await signed(args.keys, lettingIn(list, device));
	await args.wire.enter({ device, letIn: { by: args.by, signature } });
	return code;
}

/** `device` let into, or taken out of, the person's own list by this device. */
export async function markOwn(args: {
	readonly wire: OwnWire;
	readonly person: string;
	readonly keys: Keys;
	readonly by: string;
	readonly device: Device;
	readonly as: "let" | "takeOut";
}): Promise<void> {
	const { wire, person, keys, by, device, as } = args;
	const statement = (as === "let" ? lettingIn : takingOut)(hostList(person), device);
	await wire[as]({ device: device.id, by, signature: await signed(keys, statement) });
}

/**
 * Lets this device into the person's own list by a typed recovery code. Answers the code's keys, which open what was
 * sealed for it (`Line`'s `helper`); `undefined`: not the code.
 */
export async function useCode(args: {
	readonly vault: Vault;
	readonly wire: Pick<OwnWire, "enter" | "let">;
	readonly person: string;
	readonly name: string;
	readonly rows: readonly Device[];
	readonly code: string;
}): Promise<Helper | undefined> {
	const { vault, wire, person, name, rows, code } = args;
	const keys = await keysOfCode(code);
	if (keys === undefined) return undefined;
	const list = hostList(person);
	const id = await deviceId(await cardOf(keys));
	const row = rows.find((each) => each.id === id && each.kind === "code");
	// What the code itself signed says which device was first: not what the server shows, nor what was seen here before.
	const first = row && (await rootOf(list, rows, row));
	if (first === undefined) return undefined;
	const standing = await hostDevices(person, rows, { first: first.id });
	if (!standing.in.some((each) => each.id === id)) return undefined;
	await vault.remember(`first:${list}`, first.id);
	await vault.remember(`out:${list}`, undefined);
	// The code says it: nobody has to have pressed anything.
	await noteAllowed(vault, list);
	let device = await thisDevice(vault, name);
	const there = rows.find((each) => each.id === device?.id);
	// Taken out or refused once: it comes in as another device.
	if (there !== undefined && (there.takenOut !== undefined || there.refused === true)) {
		await vault.renew();
		device = await thisDevice(vault, name);
	}
	if (device === undefined) return undefined;
	const self = device;
	const letIn = { by: id, signature: await signed(keys, lettingIn(list, self)) };
	// It may have asked already: then its row is marked, else it comes with its mark.
	if (rows.some((each) => each.id === self.id)) await wire.let({ device: self.id, ...letIn });
	else await wire.enter({ device: sentOf(self), letIn });
	return { id, keys };
}

/** Another device's keys that open what was sealed for it: a recovery code's, just typed. */
export type Helper = { readonly id: string; readonly keys: Keys };

// --- a conversation --------------------------------------------------------------------------------------------------

export class Line {
	readonly #thing: string;
	readonly #me: string;
	readonly #name: string;
	readonly #vault: Vault;
	readonly #wire: Wire;
	readonly #changed: () => void;
	readonly #report: (error: unknown) => void;
	#helper: Helper | undefined;
	#state = START;
	#seen: Seen | undefined;
	#turning: Promise<void> | undefined;
	#again = false;
	#entered = "";
	#closed = false;
	#reads: boolean;
	#rows: Said[] = [];
	#shown = new Map<number, Shown>();
	#more = false;
	#loaded = false;
	#sending: Sending[] = [];
	readonly #keys = new Map<number, Uint8Array>();
	/** Boxes whose signature held, by all that is in them. */
	readonly #held = new Set<string>();
	/** The key to write under: the newest one, while none is due. */
	#newest: number | undefined;
	#made = 0;
	#failures = 0;
	#later: ReturnType<typeof setTimeout> | undefined;
	/** The newest key this device knew is not there: a restored backup, or a server that takes it back. */
	#keyGone = false;
	/** The lists that are not what this device knew. */
	#broken: readonly string[] = [];
	#turned: (() => void)[] = [];
	#self: (NewDevice & { readonly keys: Keys }) | undefined;
	#host: Standing | undefined;
	#guest: Standing | undefined;

	constructor(args: {
		readonly thing: string;
		readonly me: string;
		/** What this device calls itself. */
		readonly name: string;
		readonly vault: Vault;
		readonly wire: Wire;
		readonly helper?: Helper | undefined;
		/** Whether it reads messages; one that only seals missing keys doesn't. */
		readonly reads?: boolean;
		/** What was not sent when the conversation was last open on this page. */
		readonly unsent?: readonly Sending[];
		readonly onChange?: () => void;
		readonly onError?: (error: unknown) => void;
	}) {
		this.#thing = args.thing;
		this.#me = args.me;
		this.#name = args.name;
		this.#vault = args.vault;
		this.#wire = args.wire;
		this.#helper = args.helper;
		this.#reads = args.reads ?? true;
		this.#sending = (args.unsent ?? []).map((each) => ({ ...each, failed: true }));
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

	/** Looks again at what the server showed: something this browser keeps changed. */
	look(): void {
		if (this.#seen !== undefined) void this.#turn();
	}

	/** Once everything seen so far is dealt with. */
	async settled(): Promise<void> {
		while (this.#turning !== undefined) await this.#turning;
	}

	close(): void {
		this.#closed = true;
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
				// Tried again after a while, or with the next change; what is shown stays, and nothing is sent meanwhile.
				this.#newest = undefined;
				this.#report(error);
				const wait = Math.min(60_000, 1000 * 2 ** this.#failures++);
				clearTimeout(this.#later);
				if (!this.#closed) this.#later = setTimeout(() => void this.#turn(), wait);
			} finally {
				this.#turning = undefined;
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

	#isHost(seen: Seen): boolean {
		return seen.about.host === this.#me;
	}

	/** Whether the conversation is still between the two people it was with: who they are is the server's word. */
	async #sameTwo({ about: { host, guest = "" } }: Seen): Promise<boolean> {
		const name = `two:${this.#thing}`;
		const [was, now] = [await this.#vault.recall(name), `${host} ${guest}`];
		if (was === now) return true;
		// Nobody had joined when this device saw it first.
		if (was !== undefined && was !== `${host} `) return false;
		await this.#vault.remember(name, now);
		return true;
	}

	async #once(seen: Seen): Promise<void> {
		// Nothing is sent before this turn found a key that may be used.
		this.#newest = undefined;
		const self = await thisDevice(this.#vault, this.#name);
		this.#self = self;
		if (self === undefined) return this.#set({ kind: "unsupported" });
		if (!(await this.#sameTwo(seen))) return this.#set({ ...NOBODY, kind: "swapped" });
		const isHost = this.#isHost(seen);
		const [hosts, guests] = [hostList(seen.about.host), guestList(this.#thing)];
		const [ofHost, ofGuest] = [await known(this.#vault, hosts), await known(this.#vault, guests)];
		const host = await hostDevices(seen.about.host, seen.devices.host, ofHost);
		const added = `added:${this.#thing}`;
		const joins = isHost ? ((await this.#vault.recall(added)) === undefined ? undefined : "any") : self.id;
		const guest = await guestDevices(this.#thing, seen.devices.guest, host, ofGuest, joins);
		this.#broken = [...(host.broken ? [hosts] : []), ...(guest.broken ? [guests] : [])];
		if (this.#broken.length > 0) return this.#set({ ...NOBODY, kind: "changed" });
		await learn(this.#vault, hosts, ofHost, host);
		this.#host = host;
		this.#guest = guest;
		const [own, others] = isHost ? [host, guest] : [guest, host];
		const first = host.first?.id ?? "";
		const numbered = async (device: Device) => ({ ...device, number: await numberOf(guests, device.id, first) });
		const facts = {
			asking: isHost ? await Promise.all(guest.waiting.map(numbered)) : [],
			refused: isHost
				? await Promise.all(
						seen.devices.guest
							.filter(
								(each) =>
									each.refused === true && ![...guest.in, ...guest.out].some(({ id }) => id === each.id),
							)
							.map(numbered),
					)
				: [],
			theirs: others.in.filter(({ kind }) => kind === "browser"),
			yours: own.in.filter(({ kind }) => kind === "browser"),
			digits: host.first && guest.first ? await codeOf(host.first, guest.first) : undefined,
			number: undefined as string | undefined,
			before: [],
		};
		if (!own.in.some(({ id }) => id === self.id)) {
			const rows = isHost ? seen.devices.host : seen.devices.guest;
			const row = rows.find(({ id }) => id === self.id);
			// The host's own ask is `Contacts.enter`'s, made by the page.
			if (row === undefined && !isHost && this.#entered !== self.id) {
				await this.#wire.enter({ device: sentOf(self) });
				this.#entered = self.id;
				return;
			}
			const out = own.out.some(({ id }) => id === self.id);
			const kind = out ? "out" : row?.refused === true ? "refused" : "asks";
			if (kind === "asks") await noteAsked(this.#vault, isHost ? hosts : guests);
			const number = await numberOf(isHost ? hosts : guests, self.id, first);
			return this.#set({ ...facts, kind, number, before: rows.filter(({ id }) => id !== self.id) });
		}
		if (await isAsked(this.#vault, isHost ? hosts : guests)) {
			const number = await numberOf(isHost ? hosts : guests, self.id, first);
			return this.#set({ ...facts, asking: [], refused: [], kind: "confirm", number });
		}
		// Only now: what a device sees before it is let in, nobody compared.
		await learn(this.#vault, guests, ofGuest, guest);
		if (isHost && joins !== undefined && guest.first !== undefined) await this.#vault.remember(added, undefined);
		// The guest's first device counts for itself: a browser of the host's that doesn't know it asks for its number.
		const row = seen.devices.guest.find(({ id }) => id === self.id);
		const vouched = [...host.in, ...host.out].some(({ id }) => id === row?.letIn?.by);
		if (!isHost && !vouched) facts.number = await numberOf(guests, self.id, first);
		if (facts.theirs.length === 0) return this.#set({ ...facts, kind: "alone" });
		const boxes = await this.#checkedBoxes(seen);
		await this.#openKeys(boxes, self);
		if (isHost) {
			await this.#countIn(self, guest);
			await this.#mend(boxes, self);
		}
		const newest = await this.#dueKey(seen, boxes, self, isHost);
		if (this.#keyGone) return this.#set({ ...NOBODY, kind: "changed" });
		// Made now, or one that a device of the host's has to seal for this one: the server shows it next.
		if (newest === undefined) {
			if (this.#keys.size === 0) this.#set({ ...facts, kind: "asks" });
			return;
		}
		this.#newest = newest;
		if (this.#reads) await this.#read(seen);
		this.#set({ ...facts, kind: "ready", messages: this.#list(), older: this.#more, sending: this.#sending });
	}

	/** Signs the guest's first device, which this browser took for theirs: every other one goes by the signature. */
	async #countIn(self: NewDevice & { readonly keys: Keys }, guest: Standing): Promise<void> {
		const known = new Set([...this.#host!.in, ...this.#host!.out].map(({ id }) => id));
		// Also one that a device of the list before said so of: the host started over in this browser.
		for (const device of guest.in)
			if (device.letIn === undefined || !known.has(device.letIn.by)) await this.#let(self, device);
	}

	async #let(self: NewDevice & { readonly keys: Keys }, device: Device): Promise<void> {
		const signature = await signed(self.keys, lettingIn(guestList(this.#thing), device));
		await this.#wire.let({ device: device.id, by: self.id, signature });
	}

	/** The devices whose signature on a key or a message is read: all that are or were in. */
	#signers(): readonly Device[] {
		return [this.#host, this.#guest].flatMap((each) => (each === undefined ? [] : [...each.in, ...each.out]));
	}

	/** The boxes signed by a device that is or was in; the others are nobody's. */
	async #checkedBoxes(seen: Seen): Promise<Box[]> {
		const signers = new Map(this.#signers().map((device) => [device.id, device]));
		const good: Box[] = [];
		for (const box of seen.boxes) {
			const signer = signers.get(box.by);
			if (signer === undefined) continue;
			const statement = boxStatement(this.#thing, box);
			const name = `${box.by}|${box.signature}|${statement}`;
			if (!this.#held.has(name)) {
				if (!(await checked(signer, statement, box.signature))) continue;
				this.#held.add(name);
			}
			good.push(box);
		}
		return good;
	}

	/** Opens every key sealed for this device (or its helper) that it has not opened yet. */
	async #openKeys(boxes: readonly Box[], self: NewDevice & { readonly keys: Keys }): Promise<void> {
		for (const { id, keys } of [self, ...(this.#helper === undefined ? [] : [this.#helper])]) {
			for (const box of boxes) {
				if (box.device !== id || this.#keys.has(box.n)) continue;
				const about = utf8(boxAbout(this.#thing, box.n, box.device));
				const key = await open(keys.seal, about, fromText(box.box)).catch(() => undefined);
				if (key?.length === 32) this.#keys.set(box.n, key);
			}
		}
	}

	async #box(self: NewDevice & { readonly keys: Keys }, n: number, key: Uint8Array, device: Device): Promise<Box> {
		const about = boxAbout(this.#thing, n, device.id);
		const box = toText(await seal(fromText(device.seal), utf8(about), key));
		return { n, device: device.id, box, by: self.id, signature: await signed(self.keys, `${about}|${box}`) };
	}

	/** Seals the keys this device has for every device that is in and lacks one. */
	async #mend(there: readonly Box[], self: NewDevice & { readonly keys: Keys }): Promise<void> {
		const has = new Set(there.map(({ n, device }) => `${n} ${device}`));
		const boxes: Box[] = [];
		for (const device of [...this.#host!.in, ...this.#guest!.in])
			for (const [n, key] of this.#keys)
				if (!has.has(`${n} ${device.id}`)) boxes.push(await this.#box(self, n, key, device));
		for (let at = 0; at < boxes.length; at += 200) await this.#wire.putBoxes({ boxes: boxes.slice(at, at + 200) });
	}

	/** The key to write under; none while one is due (the file's head), which it makes, or waits to be given. */
	async #dueKey(
		seen: Seen,
		boxes: readonly Box[],
		self: NewDevice & { readonly keys: Keys },
		isHost: boolean,
	): Promise<number | undefined> {
		const newest = boxes.reduce((most, { n }) => Math.max(most, n), 0);
		const seenBefore = Number((await this.#vault.recall(`key:${this.#thing}`)) ?? 0);
		// A server that takes a key back would have this device write with one a taken out device has.
		this.#keyGone = newest < seenBefore;
		if (this.#keyGone) return undefined;
		const holders = new Set(boxes.filter(({ n }) => n === newest).map(({ device }) => device));
		const [host, guest] = [this.#host!, this.#guest!];
		const inside = new Set([...host.in, ...guest.in].map(({ id }) => id));
		const isStrangers = [...holders].some((id) => !inside.has(id));
		const isNoHosts = !isHost && !host.in.some(({ id, kind }) => kind === "browser" && holders.has(id));
		if (newest > 0 && !isStrangers && !isNoHosts) {
			if (this.#keys.has(newest)) {
				if (newest > seenBefore) await this.#vault.remember(`key:${this.#thing}`, String(newest));
				return newest;
			}
			// Let in, and not given the keys yet; one it was given and can't open is no key.
			if (!holders.has(self.id)) return undefined;
		}
		// Two pages that see different lists would go on for ever.
		if (++this.#made > KEYS_MAX) throw new Error("There is no key both sides can use, so nothing can be sent.");
		const key = random(32);
		const n = seen.boxes.reduce((most, box) => Math.max(most, box.n), 0) + 1;
		const made: Box[] = [];
		for (const device of [...host.in, ...guest.in]) made.push(await this.#box(self, n, key, device));
		// Refused: the other side was first, and its key comes with the next change.
		await this.#wire.putKey({ n, boxes: made });
		return undefined;
	}

	// --- messages ------------------------------------------------------------------------------------------------------

	#list(): Shown[] {
		const seen = new Set<string>();
		let latest = 0;
		return this.#rows.flatMap((row) => {
			const shown = this.#shown.get(row.seq);
			if (shown === undefined) return [];
			// The same message twice is one put in again.
			if (seen.has(row.id)) return [{ ...shown, ...UNREAD, kind: "unchecked" as const }];
			seen.add(row.id);
			const back = row.at < latest - 1000;
			latest = Math.max(latest, row.at);
			return [back && shown.kind === "read" ? { ...shown, moved: true } : shown];
		});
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
			if (this.#shown.get(row.seq)?.kind !== "read") this.#shown.set(row.seq, await this.#openRow(row));
		const there = new Set(this.#rows.map(({ id }) => id));
		this.#sending = this.#sending.filter(({ id }) => !there.has(id));
	}

	async #openRow(row: Said): Promise<Shown> {
		const { seq, id, at, n } = row;
		const own = this.#isHost(this.#seen!) ? this.#host! : this.#guest!;
		const about = messageAbout(this.#thing, row);
		const signer = this.#signers().find((device) => device.id === row.device);
		const genuine = signer !== undefined && (await checked(signer, `${about}|${row.body}`, row.signature));
		const mine = genuine ? [...own.in, ...own.out].some((device) => device.id === row.device) : undefined;
		const shown = { seq, id, at, n, mine, moved: false, ...UNREAD };
		const key = this.#keys.get(n);
		// With no key it can't be told a forgery from an old one: it is not read either way.
		if (key === undefined) return { ...shown, kind: "locked" };
		if (!genuine) return { ...shown, kind: "unchecked" };
		try {
			const plain = JSON.parse(new TextDecoder().decode(await decrypt(key, about, fromText(row.body)))) as {
				text?: unknown;
				pictures?: unknown;
				at?: unknown;
			};
			const sent = typeof plain.at === "number" && Number.isFinite(plain.at) ? plain.at : at;
			const said = { text: String(plain.text ?? ""), pictures: picturesOf(plain.pictures) };
			return { ...shown, kind: "read", ...said, at: sent, moved: Math.abs(sent - at) > MOVED_MS };
		} catch {
			return { ...shown, kind: "unchecked" };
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
		this.#set({ messages: this.#list(), older: more });
	}

	/** Sends a message; resolves once it is there or failed (then it stays in `sending`, for `again`). */
	async send(text: string, pictures: readonly NewPicture[] = []): Promise<void> {
		if (text.length > TEXT_MAX) throw new Error("talk: the message is too long");
		if (pictures.some(({ bytes }) => bytes.length > PICTURE_MAX)) throw new Error("talk: a picture is too large");
		const sending: Sending = { id: crypto.randomUUID(), at: Date.now(), text, pictures, failed: false };
		this.#sending = [...this.#sending, sending];
		this.#set({ sending: this.#sending });
		await this.#post(sending);
	}

	/** Sends one that failed again, or drops it. */
	async again(id: string, drop = false): Promise<void> {
		const found = this.#sending.find((each) => each.id === id && each.failed);
		if (found === undefined) return;
		if (drop) this.#sending = this.#sending.filter((each) => each !== found);
		else this.#mark(id, false);
		this.#set({ sending: this.#sending });
		if (!drop) await this.#post(found);
	}

	#mark(id: string, failed: boolean): void {
		this.#sending = this.#sending.map((each) => (each.id === id ? { ...each, failed } : each));
	}

	async #post({ id, text, pictures }: Sending): Promise<void> {
		try {
			// Refused as not under the newest key (someone was taken out while a picture went up): sealed anew.
			for (let tries = 0; tries < 4; tries++) if (await this.#say(id, text, pictures)) return;
		} catch {
			// The row says so.
		}
		this.#mark(id, true);
		this.#set({ sending: this.#sending });
	}

	/** Sends the message under the newest key; `false`: that was not the newest any more. */
	async #say(id: string, text: string, pictures: readonly NewPicture[]): Promise<boolean> {
		// What the server showed last, dealt with: no message goes under a key a taken out device has.
		await this.settled();
		const [self, n] = [this.#self, this.#newest];
		const key = n === undefined ? undefined : this.#keys.get(n);
		if (this.#state.kind !== "ready" || self === undefined || n === undefined || key === undefined) {
			await this.#next();
			return false;
		}
		const named: Picture[] = [];
		for (const picture of pictures) named.push(await this.#putPicture(n, key, picture));
		const about = messageAbout(this.#thing, { n, device: self.id, id });
		const more = named.length === 0 ? {} : { pictures: named };
		const body = toText(await encrypt(key, about, utf8(JSON.stringify({ text, at: Date.now(), ...more }))));
		const signature = await signed(self.keys, `${about}|${body}`);
		const sent = { id, n, device: self.id, body, signature };
		// Shown as the row it is once the server tells it; until then it stays among those on their way.
		if ((await this.#wire.say({ ...sent, pictures: named.map((each) => each.id) })) !== null) return true;
		await this.#next();
		return false;
	}

	/** Once the server showed something new and it was dealt with, or after a while. */
	#next(): Promise<void> {
		return new Promise((resolve) => {
			const late = setTimeout(resolve, 2000);
			this.#turned.push(() => {
				clearTimeout(late);
				resolve();
			});
		});
	}

	async #putPicture(n: number, key: Uint8Array, { bytes, ...about }: NewPicture): Promise<Picture> {
		const id = crypto.randomUUID();
		const sealed = await encrypt(key, pictureAbout(this.#thing, n, id), bytes);
		const of = Math.ceil(sealed.length / PIECE);
		for (let piece = 0; piece < of; piece++)
			await this.#wire.putPiece({ picture: id, piece, of, bytes: sealed.slice(piece * PIECE, (piece + 1) * PIECE) });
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
		const sealed = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
		let at = 0;
		for (const part of parts) {
			sealed.set(part, at);
			at += part.length;
		}
		return decrypt(key, pictureAbout(this.#thing, message.n, id), sealed);
	}

	// --- the guest's devices, for the host -----------------------------------------------------------------------------

	/** Lets a device that asks in: it gets every key so far with the next change. */
	async allow(device: Device): Promise<void> {
		await this.#let(this.#ready(), device);
	}

	async refuse(device: Device): Promise<void> {
		await this.#wire.refuse({ device: device.id });
	}

	/** Takes a device out: what is said from now on is under a key it doesn't get. */
	async takeOut(device: Device): Promise<void> {
		const self = this.#ready();
		const signature = await signed(self.keys, takingOut(guestList(this.#thing), device));
		await this.#wire.takeOut({ device: device.id, by: self.id, signature });
	}

	#ready(): NewDevice & { readonly keys: Keys } {
		if (this.#self === undefined) throw new Error("talk: not ready");
		return this.#self;
	}

	/** The person's word that this device was allowed, with the number it shows (`confirm`). */
	async confirm(): Promise<void> {
		if (this.#seen === undefined) return;
		await noteAllowed(this.#vault, this.#isHost(this.#seen) ? hostList(this.#me) : guestList(this.#thing));
		await this.#turn();
	}

	/** Goes by the devices the server shows now, after they changed (`changed`): the person said so. */
	async accept(): Promise<void> {
		// Only the list that changed: the other is as it was known.
		for (const list of this.#broken) {
			await this.#vault.remember(`first:${list}`, undefined);
			await this.#vault.remember(`out:${list}`, undefined);
		}
		// The keys known were signed by devices of the list before, or are gone with it.
		await this.#vault.remember(`key:${this.#thing}`, undefined);
		this.#entered = "";
		this.#made = 0;
		await this.#turn();
	}
}

/** How many keys a page makes for one conversation before it says that something is wrong. */
const KEYS_MAX = 8;

const UNREAD = { text: "", pictures: [] as readonly Picture[] };

/** What is told of nobody's devices: the lists are not what this device knew. */
const NOBODY = { asking: [], refused: [], theirs: [], yours: [], before: [], number: undefined, digits: undefined };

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
