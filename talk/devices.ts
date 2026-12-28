// Whose device it is, decided by signatures and by what this device has seen before, never by the server's word. No Pi
// here, no page.
//
// Two lists. The host (who added the contact) has one of their own, the same in every conversation they host: its first
// device is its root, each later one is let in by one of the list, the recovery code's among them. The guest's is one per
// conversation: its first device counts as it joins (whoever opens the invite first is the contact), each later one is let
// in by a device of the host's.
//
// The server refuses a device that is out as the one letting another in, so a taken out device can't add one. A page
// doesn't see that order in the signatures: what it holds against a server that lies about it is what it has seen itself
// (`Known`: the roots, and who was taken out).

import { type Card, checked, deviceId } from "./crypto.ts";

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
	return { ...stands, waiting: waitingOf(rows, counted), first, broken: false };
}

/** How the guest's devices of conversation `thing` stand, `host` being its host's. */
export async function guestDevices(
	thing: string,
	devices: readonly Device[],
	host: Pick<Standing, "in" | "out">,
	known: Known,
): Promise<Standing> {
	const list = guestList(thing);
	const rows = await named(devices);
	const judges = [...host.in, ...host.out];
	const counted: Device[] = [];
	for (const row of rows) if (await by(judges, row.letIn, lettingIn(list, row))) counted.push(row);
	if (known.first !== undefined && !rows.some(({ id }) => id === known.first))
		return { in: [], waiting: [], out: [], first: undefined, broken: true };
	// The one that joined, before a page of the host's signed it.
	const joined = counted.length === 0 ? rows.find((row) => row.refused !== true) : undefined;
	if (joined !== undefined && (known.first === undefined || known.first === joined.id)) counted.push(joined);
	const stands = await parted(list, counted, judges, known);
	const first = rows.find(({ id }) => id === known.first) ?? counted[0];
	return { ...stands, waiting: waitingOf(rows, counted), first, broken: false };
}

const waitingOf = (rows: readonly Device[], counted: readonly Device[]) =>
	rows.filter((row) => !counted.includes(row) && row.kind === "browser" && row.refused !== true);
