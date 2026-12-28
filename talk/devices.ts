// Whose device it is, decided by signatures, by what this device has seen before and by numbers people compare, never by
// the server's word. No Pi here, no page.
//
// Two lists. The host (who added the contact) has one of their own, the same in every conversation they host: its first
// device is its root, each later one is let in by one of the list, the recovery code's among them. The guest's is one per
// conversation: its first device counts without a signature for itself, and for the browser that added the contact, once
// (whoever opens the invite first is the contact); each later one is let in by a device of the host's.
//
// What signatures can't say is whether a new device and the one that lets it in are looking at the same list, or at each
// other at all: both show a number (`numberOf`) made of the new device and the host's first one, and the person compares.
//
// The server refuses a device that is out as the one letting another in, so a taken out device can't add one. A page
// doesn't see that order in the signatures: what it holds against a server that lies about it is what it has seen itself
// (`Known`: the roots, and who was taken out).

import { type Card, checked, deviceId, digitsOf } from "./crypto.ts";

export type Signature = { readonly by: string; readonly signature: string };

/** A device as its row says; everything in it is the server's word until `standing` checked it. */
export type Device = Card & {
	readonly id: string;
	/** What it calls itself: "Chrome on Windows". */
	readonly name: string;
	/** A browser, or the pair a recovery code stands for. */
	readonly kind: "browser" | "code";
	readonly at: number;
	readonly letIn?: Signature | undefined;
	readonly takenOut?: Signature | undefined;
	/** The host said "Not them". */
	readonly refused?: boolean | undefined;
	/** A recovery code's own signature of the list's first device: what a new browser goes by (`rootOf`). */
	readonly root?: string | undefined;
};

/** What this device saw of a list before. */
export type Known = {
	/** The list's first device. */
	readonly first?: string | undefined;
	/** Devices it saw taken out. */
	readonly out?: readonly string[] | undefined;
};

export type Standing = {
	/** The devices that count: a key is sealed for them, and what they sign is read. */
	readonly in: readonly Device[];
	/** Browsers that ask to be let in. */
	readonly waiting: readonly Device[];
	/** Devices that counted once: what they signed then is still read. */
	readonly out: readonly Device[];
	/** The first device, which the short code is made of. */
	readonly first: Device | undefined;
	/** The first device this one knows is not in the list any more: the server shows another list. */
	readonly broken: boolean;
};

export const hostList = (person: string) => `host:${person}`;
export const guestList = (thing: string) => `in:${thing}`;

/** What a recovery code signs as it is made: the first device of `list`. */
export const rooting = (list: string, first: string) => `talk/1|root|${list}|${first}`;

/** What is sealed for device `device`: key `n` of conversation `thing`. */
export const boxAbout = (thing: string, n: number, device: string) => `talk/1|key|${thing}|${n}|${device}`;

/** What the one who sealed it signs. */
export const boxStatement = (thing: string, { n, device, box }: { n: number; device: string; box: string }) =>
	`${boxAbout(thing, n, device)}|${box}`;

/** The number of device `id` that asks to be let into `list`, by the host's first device `first` as one sees it. */
export const numberOf = (list: string, id: string, first: string): Promise<string> =>
	digitsOf(`talk/1|number|${list}|${id}|${first}`);

/** The short code of a conversation: the host's half, then the guest's. */
export async function codeOf(host: Pick<Device, "id">, guest: Pick<Device, "id">): Promise<string> {
	// Each side's own digits: made of both at once, someone in between could look for two devices that match.
	const [one, other] = await Promise.all([digitsOf(`talk/1|side|${host.id}`), digitsOf(`talk/1|side|${guest.id}`)]);
	return `${one} ${other}`;
}

const about = (act: string, list: string, { id, sign, seal, kind }: Omit<Device, "name" | "at">) =>
	`talk/1|${act}|${list}|${id}|${sign}|${seal}|${kind}`;

/** What is signed to let `device` into `list`. */
export const lettingIn = (list: string, device: Omit<Device, "name" | "at">) => about("let in", list, device);

/** What is signed to take `device` out of `list`. */
export const takingOut = (list: string, device: Omit<Device, "name" | "at">) => about("take out", list, device);

/** The rows whose name is made of their keys, the oldest first. */
async function named(devices: readonly Device[]): Promise<Device[]> {
	const rows: Device[] = [];
	for (const device of devices) if ((await deviceId(device)) === device.id) rows.push(device);
	return rows.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

/** Whether one of `by` signed `statement` as `mark` says. */
async function by(devices: readonly Device[], mark: Signature | undefined, statement: string): Promise<boolean> {
	const signer = mark && devices.find(({ id }) => id === mark.by);
	return signer !== undefined && (await checked(signer, statement, mark!.signature));
}

/** `counted` (every device that is or was in) parted by who was taken out by one of `judges`. */
async function parted(list: string, counted: readonly Device[], judges: readonly Device[], known: Known) {
	const inside: Device[] = [];
	const out: Device[] = [];
	for (const device of counted) {
		const gone =
			known.out?.includes(device.id) === true || (await by(judges, device.takenOut, takingOut(list, device)));
		(gone ? out : inside).push(device);
	}
	return { in: inside, out };
}

/** How the host `person`'s own devices stand. */
export async function hostDevices(person: string, devices: readonly Device[], known: Known): Promise<Standing> {
	const list = hostList(person);
	const rows = await named(devices);
	// Not seen before: the first that nobody let in.
	const first =
		known.first === undefined
			? rows.find((row) => row.letIn === undefined && row.kind === "browser" && row.refused !== true)
			: rows.find((row) => row.id === known.first);
	if (first === undefined)
		return { in: [], waiting: [], out: [], first: undefined, broken: known.first !== undefined };
	const counted = [first];
	for (let more = true; more; ) {
		more = false;
		for (const row of rows) {
			if (counted.includes(row) || !(await by(counted, row.letIn, lettingIn(list, row)))) continue;
			counted.push(row);
			more = true;
		}
	}
	const stands = await parted(list, counted, counted, known);
	// Nobody left in a list this device knew: started over, or shown without the rest.
	if (known.first !== undefined && !stands.in.some(({ kind }) => kind === "browser"))
		return { ...stands, waiting: [], first, broken: true };
	return { ...stands, waiting: waitingOf(rows, counted), first, broken: false };
}

/** The first device of the host's list as recovery code `code`'s row says, signed by the code itself. */
export async function rootOf(list: string, devices: readonly Device[], code: Device): Promise<Device | undefined> {
	for (const device of await named(devices))
		if (code.root !== undefined && (await checked(code, rooting(list, device.id), code.root))) return device;
	return undefined;
}

/**
 * How the guest's devices of conversation `thing` stand, `host` being its host's. `joins`: which first device counts
 * without a signature: the reader's own (its id), or whichever it is (`any`: the browser that added the contact, once).
 */
export async function guestDevices(
	thing: string,
	devices: readonly Device[],
	host: Pick<Standing, "in" | "out">,
	known: Known,
	joins?: string,
): Promise<Standing> {
	const list = guestList(thing);
	const rows = await named(devices);
	const judges = [...host.in, ...host.out];
	const counted: Device[] = [];
	for (const row of rows) if (await by(judges, row.letIn, lettingIn(list, row))) counted.push(row);
	if (known.first !== undefined && !rows.some(({ id }) => id === known.first))
		return { in: [], waiting: [], out: [], first: undefined, broken: true };
	if (counted.length === 0) {
		// The one that joined, before a page of the host's signed it.
		const asked = rows.filter((row) => row.refused !== true && row.takenOut === undefined);
		const joined =
			known.first === undefined
				? asked.slice(0, 1).find(({ id }) => joins === "any" || joins === id)
				: asked.find(({ id }) => id === known.first);
		if (joined !== undefined) counted.push(joined);
	}
	const stands = await parted(list, counted, judges, known);
	const first = rows.find(({ id }) => id === known.first) ?? counted[0];
	return { ...stands, waiting: waitingOf(rows, counted), first, broken: false };
}

const waitingOf = (rows: readonly Device[], counted: readonly Device[]) =>
	rows.filter((row) => !counted.includes(row) && row.kind === "browser" && row.refused !== true);
