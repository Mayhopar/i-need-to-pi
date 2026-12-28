// What the server keeps, and every write to it: who talks to whom, the devices' public keys, the sealed keys, messages
// and pictures. It checks no caller (server.ts does) and can read nothing people say.

import {
	and,
	arr,
	bool,
	bytes,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	invalid,
	json,
	lt,
	method,
	nul,
	obj,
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
import { messages } from "./messages.ts";
import { Box, DeviceRow, PAGE, PICTURE_MAX, PIECE, Said } from "./own.ts";
import { talkPlugin } from "./plugin.ts";

/** At most this many conversations and, in one, this many devices of one person: what a page follows whole. */
export const CONVERSATIONS_MAX = 500;
const DEVICES_MAX = 50;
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

const Listed = obj({ list: str(), row: DeviceRow });
const OfThing = obj({ thing: ThingId });
const Mark = obj({ by: str(), signature: str() });

export const TalkStore = talkPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		pairs: queries(Pair, { all: obj({}), one: OfThing }),
		devices: queries(Listed, { of: obj({ lists: arr(str()) }) }),
		boxes: queries(obj({ thing: ThingId, box: Box }), { of: obj({ things: arr(ThingId) }) }),
		pair: method(OfThing, union([Pair, nul()])),
		between: method(obj({ a: PersonId, b: PersonId }), union([Pair, nul()])),
		/** The conversations of `persons`. */
		of: method(obj({ persons: arr(str()) }), arr(ThingId)),
		listed: method(obj({ list: str() }), arr(DeviceRow)),
		make: method(obj({ thing: ThingId, place: WorkspaceId, host: PersonId, guest: str(), name: str() })),
		invited: method(obj({ thing: ThingId, invite: str() })),
		/** The conversation's second person, once and for good; nothing where there is one. */
		join: method(obj({ thing: ThingId, person: PersonId })),
		drop: method(OfThing),
		/** Forgets the devices of lists nobody has any more. */
		forget: method(obj({ lists: arr(str()) })),
		/** Adds a device to a list; one that is there keeps its row. With `only`, the list begins with it. */
		enter: method(obj({ list: str(), row: DeviceRow, only: opt(bool()) })),
		mark: method(
			obj({
				list: str(),
				device: str(),
				letIn: opt(Mark),
				takenOut: opt(Mark),
				refused: opt(bool()),
			}),
		),
		putKey: method(obj({ thing: ThingId, n: int(), boxes: arr(Box) }), bool()),
		putBoxes: method(obj({ thing: ThingId, boxes: arr(Box) })),
		say: method(
			obj({
				thing: ThingId,
				host: bool(),
				id: str(),
				n: int(),
				device: str(),
				body: str(),
				signature: str(),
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
	columns: { list: str(), id: str(), row: json(DeviceRow, { version: 1 }) },
	key: ["list", "id"],
});

const Boxes = talkPlugin.table("boxes", {
	version: 1,
	columns: { thing: ThingId, n: int(), device: str(), box: str(), by: str(), signature: str() },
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
		device: str(),
		body: str(),
		signature: str(),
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
				{ map: ({ list, row }) => ({ list, row }), reads: ["list", "row"] },
				{
					of: ({ lists }: { lists: string[] }) => query(Devices).where((row) => inArray(row.list, lists)),
				},
			),
			boxes: self.queries(
				boxes,
				{
					map: ({ thing, ...box }) => ({ thing, box }),
					reads: ["thing", "n", "device", "box", "by", "signature"],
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
			listed: ({ list }, ctx) =>
				self.tx(
					async (tx) =>
						(
							await all(
								tx.rows(
									devices,
									query(Devices).where((row) => eq(row.list, list)),
								),
							)
						).map(({ row }) => row),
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
					tx.deleteWhere(devices, (row) => eq(row.list, `in:${thing}`));
					return null;
				}, ctx),
			forget: ({ lists }, ctx) =>
				self.tx((tx) => {
					tx.deleteWhere(devices, (row) => inArray(row.list, lists));
					return null;
				}, ctx),
			enter: ({ list, row, only }, ctx) =>
				self.tx(async (tx) => {
					if (only === true) tx.deleteWhere(devices, (each) => eq(each.list, list));
					else {
						const there = await all(
							tx.rows(
								devices,
								query(Devices).where((each) => eq(each.list, list)),
							),
						);
						if (there.some(({ id }) => id === row.id)) return null;
						if (there.length >= DEVICES_MAX) throw invalid("args", "talk: too many devices in this list");
					}
					tx.put(devices, { list, id: row.id, row });
					return null;
				}, ctx),
			mark: ({ list, device, ...marks }, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(devices, { list, id: device });
					if (there === undefined) throw invalid("args", "talk: no such device in this list");
					const given = Object.fromEntries(Object.entries(marks).filter(([, value]) => value !== undefined));
					tx.put(devices, { ...there, row: { ...there.row, ...given } });
					return null;
				}, ctx),
			putKey: ({ thing, n, boxes: sealed }, ctx) =>
				self.tx(async (tx) => {
					await mustHave(tx, thing);
					const newest = (await tx.page(boxes, newestKey(thing), 1)).items[0]?.n ?? 0;
					if (n !== newest + 1) return false;
					for (const box of sealed) tx.put(boxes, { thing, ...box });
					return true;
				}, ctx),
			putBoxes: ({ thing, boxes: sealed }, ctx) =>
				self.tx(async (tx) => {
					await mustHave(tx, thing);
					const newest = (await tx.page(boxes, newestKey(thing), 1)).items[0]?.n ?? 0;
					for (const box of sealed) {
						// A box that is there stays: nobody seals a device's key anew over the one it reads with.
						const { n, device } = box;
						if (n <= newest && (await tx.get(boxes, { thing, n, device })) === undefined)
							tx.put(boxes, { thing, ...box });
					}
					return null;
				}, ctx),
			say: ({ thing, host: byHost, pictures, ...message }, ctx) =>
				self.tx(async (tx) => {
					const pair = await mustHave(tx, thing);
					// Sent again after an answer that got lost: the same message.
					const sent = query(Messages).where((row) => and(eq(row.thing, thing), eq(row.id, message.id)));
					const again = (await all(tx.rows(said, sent)))[0];
					if (again !== undefined) return { seq: again.seq, at: again.at };
					const newest = (await tx.page(boxes, newestKey(thing), 1)).items[0]?.n ?? 0;
					if (message.n !== newest) return null;
					const holds = query(Boxes).where((row) => and(eq(row.thing, thing), eq(row.n, newest)));
					const holders = new Set((await all(tx.rows(boxes, holds))).map(({ device }) => device));
					const lists = query(Devices).where((row) => inArray(row.list, [`host:${pair.host}`, `in:${thing}`]));
					for await (const { id, row } of tx.rows(devices, lists))
						if (row.takenOut !== undefined && holders.has(id)) return null;
					for (const picture of pictures) {
						const parts = query(Pieces).where((row) => and(eq(row.thing, thing), eq(row.picture, picture)));
						const found = await all(tx.rows(pieces, parts));
						if (found.length === 0 || found.length !== found[0]!.of)
							throw invalid("args", "talk: a picture of the message did not arrive whole");
						for (const { piece } of found) tx.update(pieces, { thing, picture, piece }, { sent: true });
					}
					const seq = pair.last + 1;
					const at = Date.now();
					tx.put(said, { thing, seq, at, ...message });
					tx.update(
						pairs,
						{ thing },
						{
							...{ last: seq, lastAt: at },
							// What one says, one has seen.
							...(byHost ? { hostLast: seq, hostSeen: seq } : { guestLast: seq, guestSeen: seq }),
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

const newestKey = (thing: ThingId) =>
	query(Boxes)
		.where((row) => eq(row.thing, thing))
		.orderBy((row) => row.n, "desc");
