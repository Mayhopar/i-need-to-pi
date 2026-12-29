// What the server keeps, and every write to it: who talks to whom, the devices' public keys, the sealed keys, messages
// and pictures. It checks no caller (server.ts does) and can read nothing people say.

import {
	and,
	arr,
	bool,
	bytes,
	eq,
	type FacetHost,
	forbidden,
	gt,
	inArray,
	int,
	invalid,
	json,
	lt,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	ThingId,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { counting, type Device, isThere } from "./devices.ts";
import { messages } from "./messages.ts";
import { Box, PAGE, PICTURE_MAX, PIECE, Said } from "./own.ts";
import { talkPlugin } from "./plugin.ts";

/** At most this many conversations: what a page follows whole. */
export const CONVERSATIONS_MAX = 500;
/** At most this many devices of one person that count, and rows of theirs with those that wait or once counted. */
const DEVICES_MAX = 50;
export const ROWS_MAX = 200;
/** A picture sent up with no message naming it goes after a day. */
const UNSENT_MS = 24 * 60 * 60 * 1000;

/** A conversation; `guest` is "" and `name` the invited one's until someone joined. `…Last`: their newest message. */
export const Pair = obj({
	thing: ThingId,
	/** Global, where its thing lives: part of its address. */
	place: WorkspaceId,
	host: PersonId,
	guest: str(),
	name: str(),
	invite: str(),
	madeAt: int(),
	last: int(),
	lastAt: int(),
	hostLast: int(),
	guestLast: int(),
	hostSeen: int(),
	guestSeen: int(),
});
export type Pair = Static<typeof Pair>;

const DeviceRow = obj({
	person: PersonId,
	id: str(),
	seal: str(),
	name: str(),
	at: num(),
	since: num(),
	signIn: str(),
	provider: str(),
	allowed: bool(),
	asked: num(),
});
const OfThing = obj({ thing: ThingId });
/** Who calls, by which sign-in, and the sign-ins there are now of everyone the call is about: which devices count. */
const Caller = obj({ person: PersonId, signIn: str(), signIns: arr(str()) });
type Caller = Static<typeof Caller>;

export const TalkStore = talkPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		pairs: queries(Pair, { all: obj({}), one: OfThing }),
		devices: queries(DeviceRow, { of: obj({ persons: arr(PersonId) }) }),
		boxes: queries(obj({ thing: ThingId, box: Box }), { of: obj({ things: arr(ThingId) }) }),
		pair: method(OfThing, union([Pair, nul()])),
		between: method(obj({ a: PersonId, b: PersonId }), union([Pair, nul()])),
		/** The conversations of `persons`. */
		of: method(obj({ persons: arr(str()) }), arr(ThingId)),
		make: method(obj({ thing: ThingId, place: WorkspaceId, host: PersonId, guest: str(), name: str() })),
		invited: method(obj({ thing: ThingId, invite: str() })),
		/** The conversation's second person, once and for good; nothing where there is one. */
		join: method(obj({ thing: ThingId, person: PersonId })),
		drop: method(OfThing),
		/** Forgets the devices of persons who are gone. */
		forget: method(obj({ persons: arr(PersonId) })),
		/**
		 * The caller's browser is a device of theirs; one that is there keeps what it was given. `false`: it is new, or
		 * there with another sign-in, and the caller has not proven to have its key. `adds`: they are adding a contact on it.
		 */
		enter: method(
			obj({ caller: Caller, id: str(), seal: str(), name: str(), provider: str(), isProven: bool(), adds: bool() }),
			bool(),
		),
		ask: method(obj({ caller: Caller, device: str() })),
		answer: method(obj({ caller: Caller, device: str(), allow: bool() })),
		putKey: method(obj({ caller: Caller, thing: ThingId, n: int(), boxes: arr(Box) }), bool()),
		putBoxes: method(obj({ caller: Caller, thing: ThingId, boxes: arr(Box) })),
		say: method(
			obj({
				caller: Caller,
				thing: ThingId,
				id: str(),
				n: int(),
				body: str(),
				pictures: arr(str()),
			}),
			union([obj({ seq: int(), at: int() }), nul()]),
		),
		page: method(
			obj({ thing: ThingId, before: opt(int()), after: opt(int()) }),
			obj({ rows: arr(Said), more: bool() }),
		),
		seen: method(obj({ thing: ThingId, host: bool(), seq: int() })),
		putPiece: method(obj({ thing: ThingId, picture: str(), piece: int(), of: int(), bytes: bytes() })),
		getPiece: method(
			obj({ thing: ThingId, picture: str(), piece: int() }),
			union([obj({ bytes: bytes(), of: int() }), nul()]),
		),
	},
});

const Pairs = talkPlugin.table("conversations", {
	version: 1,
	columns: {
		thing: ThingId,
		place: WorkspaceId,
		host: PersonId,
		guest: str(),
		name: str(),
		invite: str(),
		madeAt: int(),
		last: int(),
		lastAt: int(),
		hostLast: int(),
		guestLast: int(),
		hostSeen: int(),
		guestSeen: int(),
	},
	key: ["thing"],
});

const Devices = talkPlugin.table("devices", {
	version: 1,
	columns: {
		person: PersonId,
		id: str(),
		seal: str(),
		name: str(),
		at: int(),
		since: int(),
		signIn: str(),
		provider: str(),
		allowed: bool(),
		asked: int(),
	},
	key: ["person", "id"],
});

const Boxes = talkPlugin.table("boxes", {
	version: 1,
	columns: { thing: ThingId, n: int(), device: str(), box: str() },
	key: ["thing", "n", "device"],
});

const Messages = talkPlugin.table("messages", {
	version: 1,
	columns: {
		thing: ThingId,
		seq: int(),
		id: str(),
		at: int(),
		n: int(),
		by: json(oneOf("host", "guest"), { version: 1 }),
		body: str(),
	},
	key: ["thing", "seq"],
	indexes: { by_id: ["thing", "id"] },
});

/** A sealed picture's pieces, base64; `sent` once a message names it. */
const Pieces = talkPlugin.table("pieces", {
	version: 1,
	columns: { thing: ThingId, picture: str(), piece: int(), of: int(), at: int(), sent: bool(), bytes: str() },
	key: ["thing", "picture", "piece"],
	indexes: { by_unsent: ["thing", "sent", "at"] },
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TalkStore, (_params, self) => {
		const pairs = self.table(Pairs);
		const devices = self.table(Devices);
		const boxes = self.table(Boxes);
		const said = self.table(Messages);
		const pieces = self.table(Pieces);

		const mustHave = async (tx: Tx, thing: ThingId) => {
			const pair = await tx.get(pairs, { thing });
			if (pair === undefined) throw invalid("args", "talk: no such conversation");
			return pair;
		};
		const all = async <T>(rows: AsyncIterable<T>): Promise<T[]> => {
			const found: T[] = [];
			for await (const row of rows) found.push(row);
			return found;
		};

		const devicesOf = (tx: Tx, persons: readonly string[]) =>
			all(
				tx.rows(
					devices,
					query(Devices).where((row) => inArray(row.person, persons as PersonId[])),
				),
			);
		/** Refuses a caller whose sign-in is none of a device in `counted`: read as the write is made. */
		const mustCount = (counted: readonly Device[], { person, signIn }: Caller) => {
			if (!counted.some((device) => device.person === person && device.signIn === signIn)) throw notIn();
		};
		/** The conversation, and the devices of its two that count; the caller's has to be one. */
		const counted = async (tx: Tx, thing: ThingId, caller: Caller) => {
			const pair = await mustHave(tx, thing);
			const rows = counting(await devicesOf(tx, [pair.host, pair.guest]), new Set(caller.signIns));
			mustCount(rows, caller);
			const own = new Set(rows.filter(({ signIn }) => signIn === caller.signIn).map(({ id }) => id));
			return { pair, ids: new Set(rows.map(({ id }) => id)), own };
		};
		/** When `row` first counted, now if it does so now; refused where it would be one too many beside `others`. */
		const countsSince = (row: Device, others: readonly Device[], now: ReadonlySet<string>) => {
			if (counting([row], now).length === 0) return row.since;
			if (counting(others, now).length >= DEVICES_MAX)
				throw invalid("args", "talk: too many devices", { message: messages.message("tooMany") });
			return row.since === 0 ? Date.now() : row.since;
		};
		const newestOf = async (tx: Tx, thing: ThingId) => (await tx.page(boxes, newestKey(thing), 1)).items[0]?.n ?? 0;

		return {
			pairs: self.queries(
				pairs,
				{
					map: ({
						thing,
						host,
						place,
						guest,
						name,
						invite,
						madeAt,
						last,
						lastAt,
						hostLast,
						guestLast,
						hostSeen,
						guestSeen,
					}) => ({
						thing,
						host,
						place,
						guest,
						name,
						invite,
						madeAt,
						last,
						lastAt,
						hostLast,
						guestLast,
						hostSeen,
						guestSeen,
					}),
					reads: [
						"thing",
						"host",
						"place",
						"guest",
						"name",
						"invite",
						"madeAt",
						"last",
						"lastAt",
						"hostLast",
						"guestLast",
						"hostSeen",
						"guestSeen",
					],
				},
				{
					all: (_args: object) => query(Pairs),
					one: ({ thing }: { thing: ThingId }) => query(Pairs).where((row) => eq(row.thing, thing)),
				},
			),
			devices: self.queries(
				devices,
				{
					map: ({ person, id, seal, name, at, since, signIn, provider, allowed, asked }) => ({
						...{ person, id, seal, name, at, since, signIn, provider, allowed, asked },
					}),
					reads: ["person", "id", "seal", "name", "at", "since", "signIn", "provider", "allowed", "asked"],
				},
				{
					of: ({ persons }: { persons: PersonId[] }) =>
						query(Devices).where((row) => inArray(row.person, persons)),
				},
			),
			boxes: self.queries(
				boxes,
				{
					map: ({ thing, ...box }) => ({ thing, box }),
					reads: ["thing", "n", "device", "box"],
				},
				{ of: ({ things }: { things: ThingId[] }) => query(Boxes).where((row) => inArray(row.thing, things)) },
			),
			pair: ({ thing }, ctx) => self.tx(async (tx) => (await tx.get(pairs, { thing })) ?? null, ctx),
			between: ({ a, b }, ctx) =>
				self.tx(async (tx) => {
					const found = (await all(tx.rows(pairs, query(Pairs)))).find(
						({ host, guest }) => (host === a && guest === b) || (host === b && guest === a),
					);
					return found ?? null;
				}, ctx),
			of: ({ persons }, ctx) =>
				self.tx(
					async (tx) =>
						(await all(tx.rows(pairs, query(Pairs))))
							.filter(({ host, guest }) => persons.includes(host) || persons.includes(guest))
							.map(({ thing }) => thing),
					ctx,
				),
			make: ({ thing, place, host, guest, name }, ctx) =>
				self.tx(async (tx) => {
					if ((await all(tx.rows(pairs, query(Pairs)))).length >= CONVERSATIONS_MAX)
						throw invalid("args", "talk: too many conversations", { message: messages.message("full") });
					const now = Date.now();
					tx.put(pairs, {
						...{ thing, place, host, guest, name, invite: "", madeAt: now, last: 0, lastAt: now },
						...{ hostLast: 0, guestLast: 0, hostSeen: 0, guestSeen: 0 },
					});
					return null;
				}, ctx),
			invited: ({ thing, invite }, ctx) =>
				self.tx(async (tx) => {
					await mustHave(tx, thing);
					tx.update(pairs, { thing }, { invite });
					return null;
				}, ctx),
			join: ({ thing, person }, ctx) =>
				self.tx(async (tx) => {
					const pair = await tx.get(pairs, { thing });
					if (pair === undefined || pair.guest !== "" || pair.host === person) return null;
					// Two people have one conversation: a second link of someone who is a contact already opens nothing new.
					for await (const { host, guest } of tx.rows(pairs, query(Pairs)))
						if ((host === pair.host && guest === person) || (host === person && guest === pair.host)) return null;
					tx.update(pairs, { thing }, { guest: person, invite: "", lastAt: Date.now() });
					return null;
				}, ctx),
			drop: ({ thing }, ctx) =>
				self.tx((tx) => {
					tx.delete(pairs, { thing });
					tx.deleteWhere(boxes, (row) => eq(row.thing, thing));
					tx.deleteWhere(said, (row) => eq(row.thing, thing));
					tx.deleteWhere(pieces, (row) => eq(row.thing, thing));
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx((tx) => {
					tx.deleteWhere(devices, (row) => inArray(row.person, persons));
					return null;
				}, ctx),
			enter: ({ caller: { person, signIn, signIns }, id, seal, name, provider: by, isProven, adds }, ctx) =>
				self.tx(async (tx) => {
					const now = new Set(signIns);
					const rows = await devicesOf(tx, [person]);
					const known = rows.find((row) => row.id === id);
					// A sign-in that ended just now is one Pi doesn't know: the row keeps what it was judged by.
					const provider = by === "" && known !== undefined ? known.provider : by;
					if (known?.signIn === signIn && known.name === name && known.provider === provider) return true;
					if (known?.signIn !== signIn && !isProven) return false;
					// A sign-in is one browser's: another device with it is this one before its storage was cleared.
					const others = rows.filter((row) => row.id !== id && row.signIn !== signIn);
					// By itself only the very first, where it adds a contact: else it waits, whatever became of others.
					const came = known ?? { at: Date.now(), since: 0, allowed: adds && rows.length === 0, asked: 0 };
					const next = { ...came, person, id, seal, name, signIn, provider };
					const since = countsSince(next, others, now);
					for (const { id: old, signIn: its, since: counted } of rows) {
						if (old === id || its !== signIn) continue;
						// One that counted is still told of (server.ts's `came`).
						if (counted === 0) tx.delete(devices, { person, id: old });
						else tx.update(devices, { person, id: old }, { signIn: "", allowed: false });
					}
					if (known === undefined && others.length >= ROWS_MAX) {
						const counts = counting(others, now);
						// Those that never counted go first, of them those without a sign-in; never one that counts.
						const [gone] = others
							.filter((row) => !counts.includes(row))
							.sort(
								(a, b) =>
									Number(a.since > 0) - Number(b.since > 0) ||
									Number(isThere(a, now)) - Number(isThere(b, now)) ||
									a.at - b.at,
							);
						if (gone !== undefined) tx.delete(devices, { person, id: gone.id });
					}
					tx.put(devices, { ...next, since });
					return true;
				}, ctx),
			ask: ({ caller: { person, signIn, signIns }, device }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(devices, { person, id: device });
					if (row === undefined || row.signIn !== signIn) throw notIn();
					if (counting([row], new Set(signIns)).length === 0)
						tx.update(devices, { person, id: device }, { asked: Date.now() });
					return null;
				}, ctx),
			answer: ({ caller, device, allow }, ctx) =>
				self.tx(async (tx) => {
					const { person } = caller;
					const rows = await devicesOf(tx, [person]);
					const now = new Set(caller.signIns);
					const counts = counting(rows, now);
					// While none counts there is none to ask: the person's press on the waiting one itself does.
					const own = rows.find(({ id, signIn }) => id === device && signIn === caller.signIn);
					const isAlone = allow && counts.length === 0 && own !== undefined && isThere(own, now);
					if (!isAlone) mustCount(counts, caller);
					const row = rows.find(({ id }) => id === device);
					if (row === undefined) throw invalid("args", "talk: no such device");
					const others = rows.filter((each) => each !== row);
					const allowed = allow
						? { allowed: true, since: countsSince({ ...row, allowed: true }, others, now) }
						: {};
					tx.update(devices, { person, id: device }, { asked: 0, ...allowed });
					return null;
				}, ctx),
			putKey: ({ caller, thing, n, boxes: sealed }, ctx) =>
				self.tx(async (tx) => {
					const { ids } = await counted(tx, thing, caller);
					// Also where a device stopped counting meanwhile: the page looks again and makes another.
					if (n !== (await newestOf(tx, thing)) + 1 || sealed.some(({ device }) => !ids.has(device))) return false;
					for (const box of sealed) tx.put(boxes, { thing, ...box });
					return true;
				}, ctx),
			putBoxes: ({ caller, thing, boxes: sealed }, ctx) =>
				self.tx(async (tx) => {
					const { ids } = await counted(tx, thing, caller);
					const newest = await newestOf(tx, thing);
					for (const box of sealed) {
						// A box that is there stays: nobody seals a device's key anew over the one it reads with.
						const { n, device } = box;
						if (n <= newest && ids.has(device) && (await tx.get(boxes, { thing, n, device })) === undefined)
							tx.put(boxes, { thing, ...box });
					}
					return null;
				}, ctx),
			say: ({ caller, thing, pictures, ...message }, ctx) =>
				self.tx(async (tx) => {
					const { pair, ids, own } = await counted(tx, thing, caller);
					const byHost = pair.host === caller.person;
					// Sent again after an answer that got lost: the same message.
					const sent = query(Messages).where((row) => and(eq(row.thing, thing), eq(row.id, message.id)));
					const again = (await all(tx.rows(said, sent)))[0];
					if (again !== undefined) return { seq: again.seq, at: again.at };
					const newest = await newestOf(tx, thing);
					if (message.n !== newest) return null;
					const holds = query(Boxes).where((row) => and(eq(row.thing, thing), eq(row.n, newest)));
					if ((await all(tx.rows(boxes, holds))).some(({ device }) => !ids.has(device))) return null;
					for (const picture of pictures) {
						const parts = query(Pieces).where((row) => and(eq(row.thing, thing), eq(row.picture, picture)));
						const found = await all(tx.rows(pieces, parts));
						if (found.length === 0 || found.length !== found[0]!.of)
							throw invalid("args", "talk: a picture of the message did not arrive whole");
						for (const { piece } of found) tx.update(pieces, { thing, picture, piece }, { sent: true });
					}
					// What one says, one has seen, but for what this browser has no key for yet.
					const sealed = await all(
						tx.rows(
							boxes,
							query(Boxes).where((row) => eq(row.thing, thing)),
						),
					);
					const opens = new Set(sealed.filter(({ device }) => own.has(device)).map(({ n }) => n));
					const unseen = query(Messages).where((row) =>
						and(eq(row.thing, thing), gt(row.seq, byHost ? pair.hostSeen : pair.guestSeen)),
					);
					const hasSeen = (await all(tx.rows(said, unseen))).every(({ n }) => opens.has(n));
					const seq = pair.last + 1;
					const at = Date.now();
					tx.put(said, { thing, seq, at, by: byHost ? "host" : "guest", ...message });
					tx.update(
						pairs,
						{ thing },
						{
							...{ last: seq, lastAt: at },
							...(byHost ? { hostLast: seq } : { guestLast: seq }),
							...(!hasSeen ? {} : byHost ? { hostSeen: seq } : { guestSeen: seq }),
						},
					);
					return { seq, at };
				}, ctx),
			page: ({ thing, before, after }, ctx) =>
				self.tx(async (tx) => {
					const rows = query(Messages);
					const wanted =
						after === undefined
							? rows
									.where((row) =>
										before === undefined
											? eq(row.thing, thing)
											: and(eq(row.thing, thing), lt(row.seq, before)),
									)
									.orderBy((row) => row.seq, "desc")
							: rows
									.where((row) => and(eq(row.thing, thing), gt(row.seq, after)))
									.orderBy((row) => row.seq, "asc");
					const found = (await tx.page(said, wanted, PAGE + 1)).items;
					const page = found.slice(0, PAGE).map(({ thing: _thing, ...row }) => row);
					return { rows: after === undefined ? page.reverse() : page, more: found.length > PAGE };
				}, ctx),
			seen: ({ thing, host: byHost, seq }, ctx) =>
				self.tx(async (tx) => {
					const pair = await mustHave(tx, thing);
					const upTo = Math.min(seq, pair.last);
					if (upTo > (byHost ? pair.hostSeen : pair.guestSeen))
						tx.update(pairs, { thing }, byHost ? { hostSeen: upTo } : { guestSeen: upTo });
					return null;
				}, ctx),
			putPiece: ({ thing, picture, piece, of, bytes: part }, ctx) =>
				self.tx(async (tx) => {
					await mustHave(tx, thing);
					const now = Date.now();
					if (piece >= of || (of - 1) * PIECE > PICTURE_MAX + 1024)
						throw invalid("args", "talk: the picture is too large", { message: messages.message("tooLarge") });
					const there = await tx.get(pieces, { thing, picture, piece });
					if (there?.sent === true) throw invalid("args", "talk: a sent picture does not change");
					const body = Buffer.from(part).toString("base64");
					tx.put(pieces, { thing, picture, piece, of, at: now, sent: false, bytes: body });
					// Last: a table is not read by key after it.
					tx.deleteWhere(pieces, (row) =>
						and(eq(row.thing, thing), eq(row.sent, false), lt(row.at, now - UNSENT_MS)),
					);
					return null;
				}, ctx),
			getPiece: ({ thing, picture, piece }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(pieces, { thing, picture, piece });
					return found === undefined
						? null
						: { bytes: new Uint8Array(Buffer.from(found.bytes, "base64")), of: found.of };
				}, ctx),
		};
	});
}

const notIn = () => forbidden("talk: this device does not count", { message: messages.message("notIn") });

const newestKey = (thing: ThingId) =>
	query(Boxes)
		.where((row) => eq(row.thing, thing))
		.orderBy((row) => row.n, "desc");
