// What Talk's facets share: a conversation's thing, the two objects pages hold, and what goes over the wire. The server
// gets nothing it could read: messages, pictures and keys are sealed on the device that sends them (crypto.ts), and
// whose device it is Pi's sign-ins say (devices.ts). No session's worker is let in on either object.

import {
	admin,
	arr,
	bool,
	bytes,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { talkPlugin } from "./plugin.ts";

/**
 * A conversation's thing: its address, and what an invite link opens. It lives in Global, and a thing of Global comes
 * down to everyone with a role anywhere below, at Participant: so its one tick is Admin's, for people alone, and its two
 * people are Admin of that one thing. Its name says nothing. It keeps nothing itself: `Conversation` does, for its two
 * people only.
 */
export const ConversationKind = talkPlugin.thing("conversation", {
	version: 1,
	methods: {
		/** The one who opened the invite becomes the contact; nothing for anyone else. */
		join: method(),
	},
	ticks: {
		open: { label: messages.message("tickOpen"), for: "people", gives: ["join"], atLeast: admin },
	},
	placeAtLeast: admin,
});

/** A conversation thing's name, the same for each: an Admin of a place below may count such rows. */
export const THING_NAME = "Conversation";

const Id = str({ min: 1, max: 100 });
const Sealed = str({ min: 1, max: 1000 });

/** One of the person's own devices, as they see it. */
const OwnDevice = obj({
	id: str(),
	name: str(),
	at: num(),
	/** Its sign-in is there still. */
	there: bool(),
	/** Keys are sealed for it (devices.ts's `counting`). */
	counts: bool(),
	/** When it asked to be allowed; 0: it doesn't, or its sign-in is gone. */
	asked: num(),
});
export type OwnDevice = Static<typeof OwnDevice>;

/** Who of a conversation's two: who added the contact, or the contact. */
const By = oneOf("host", "guest");

/** A device a conversation's keys are sealed for. */
const Counting = obj({
	id: str(),
	by: By,
	seal: str(),
});

/** A new device of one of the two, for the line that says so: it stays when the device doesn't count any more. */
const Came = obj({
	by: By,
	name: str(),
	/** When it first counted. */
	at: num(),
});

/** Conversation key `n`, sealed for `device`. */
export const Box = obj({ n: int({ min: 1 }), device: Id, box: Sealed });
export type Box = Static<typeof Box>;

/** At most this many boxes in one call. */
const BOXES_MAX = 500;

export const Contact = obj({
	thing: ThingId,
	/** Where the thing lives: part of its address. */
	place: WorkspaceId,
	/** Whether the reader added the other: may remove the conversation. */
	host: bool(),
	/** The other's name, or the one they were invited by. */
	name: str(),
	/** The other; none while invited. */
	person: opt(PersonId),
	/** The other has this Pi open, on a device that counts. */
	here: bool(),
	unread: bool(),
	/** The newest message the reader has seen; 0: none. */
	seen: int(),
	/** A device of the two lacks a key: a page of theirs that has it seals it, with nothing on screen. */
	lacks: bool(),
	/** When something was last said, or the contact was made. */
	at: num(),
});
export type Contact = Static<typeof Contact>;

/** The longest text sent on to an agent chat. */
export const PASS_MAX = 40_000;

/**
 * This Pi's contacts as the person holding it has them, and their own devices. For every signed-in person; adding and
 * removing are an owner's.
 */
export const Contacts = talkPlugin.remote("contacts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		me: obj({ person: PersonId, name: str(), owner: bool() }),
		/** The last talked to first. */
		rows: arr(Contact),
		/** The person's own devices, the same for all their conversations. */
		own: arr(OwnDevice),
	},
	methods: {
		/**
		 * Makes a contact of `person`, or of whoever opens the link answered as `url`. Refused for a person who is one
		 * already.
		 */
		add: method(
			union([obj({ person: PersonId }), obj({ invite: str({ min: 1, max: 100 }) })]),
			obj({ thing: ThingId, url: opt(str()) }),
		),
		/** The link of a contact still invited: the same one, or a new one once it ran out or was used up. */
		link: method(obj({ thing: ThingId }), obj({ url: str() })),
		/** Deletes the conversation for both, and takes the other out of `chats`. */
		remove: method(obj({ thing: ThingId, chats: arr(WorkspaceId, { max: 500 }) })),
		/**
		 * This browser is a device of the caller's; whose, and by which sign-in, the server knows. Only a browser that has
		 * the key of `seal` comes in: the answer is a box to open, and what is in it the `proof` of a second call; `null`:
		 * it is in. `adds`: the person is adding a contact on it, which lets their very first in however it was opened.
		 */
		enter: method(
			obj({
				seal: str({ min: 1, max: 100 }),
				name: str({ min: 1, max: 100 }),
				adds: opt(bool()),
				proof: opt(Sealed),
			}),
			union([str(), nul()]),
		),
		/** The caller's own device, which doesn't count, asks to be allowed on one that does. */
		ask: method(obj({ device: Id })),
		/**
		 * From a device that counts: another of the person's counts from now on, or is told no. `allow` also for the
		 * caller's own device, while none of the person's counts.
		 */
		allow: method(obj({ device: Id })),
		refuse: method(obj({ device: Id })),
		/** Puts `text`, chosen and maybe changed by the person, into agent chat `chat` as their own message. */
		pass: method(obj({ chat: WorkspaceId, text: str({ min: 1, max: PASS_MAX }), requestId: Id })),
	},
});

/** The most characters a message has once sealed, its pictures' names among them. */
const BODY_MAX = 120_000;

/** A message as the server keeps it. */
export const Said = obj({
	seq: int(),
	id: str(),
	at: num(),
	n: int(),
	by: By,
	body: str(),
});
export type Said = Static<typeof Said>;

export const PICTURE_MAX = 10 * 1024 * 1024;
/** A picture goes in pieces of this size: a message above 1 MiB from a page closes its link. */
export const PIECE = 384 * 1024;
const PICTURES_MAX = 10;
export const PAGE = 50;

/**
 * One conversation, for its two people. Its state is the same for all sign-ins of one person: also a browser that
 * waits sees it, and can open nothing of it.
 */
export const Conversation = talkPlugin.remote("conversation-of", {
	version: 1,
	params: { thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		about: obj({ host: PersonId, guest: opt(PersonId), names: obj({ host: str(), guest: str() }) }),
		/** Those that count, of both. */
		devices: arr(Counting),
		/** The new devices of both since the conversation was made, not a person's first; the oldest first. */
		came: arr(Came),
		boxes: arr(Box),
		/** The newest message's number; 0: none. */
		last: int(),
	},
	methods: {
		/** Key `n`, a new one, sealed for every device that counts; refused (`false`) where it is not the next. */
		putKey: method(obj({ n: int({ min: 1 }), boxes: arr(Box, { min: 1, max: BOXES_MAX }) }), bool()),
		/** Keys that are there, sealed for devices that lack them. */
		putBoxes: method(obj({ boxes: arr(Box, { min: 1, max: BOXES_MAX }) })),
		say: method(
			obj({
				id: Id,
				n: int({ min: 1 }),
				body: str({ min: 1, max: BODY_MAX }),
				pictures: arr(Id, { max: PICTURES_MAX }),
			}),
			// `null`: not under the newest key, or a device that doesn't count has that one.
			union([obj({ seq: int(), at: num() }), nul()]),
		),
		/** The newest messages before `before`, or the ones from `after` on; the oldest first. */
		page: method(obj({ before: opt(int()), after: opt(int()) }), obj({ rows: arr(Said), more: bool() })),
		/** The reader has seen the messages up to `seq`. */
		seen: method(obj({ seq: int({ min: 0 }) })),
		/** Piece `piece` of `of` of a sealed picture, which goes with the message that names it. */
		putPiece: method(
			obj({ picture: Id, piece: int({ min: 0 }), of: int({ min: 1, max: 64 }), bytes: bytes({ max: PIECE }) }),
		),
		getPiece: method(obj({ picture: Id, piece: int({ min: 0 }) }), obj({ bytes: bytes(), of: int() })),
	},
});
