// What Talk's facets share: a conversation's thing, the two objects pages hold, and what goes over the wire. The server
// gets nothing it could read: messages, pictures and keys are sealed on the device that sends them (crypto.ts), and
// whose device it is rests on signatures (devices.ts). No session's worker is let in on either object.

import {
	admin,
	arr,
	bool,
	bytes,
	type IdOf,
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
export type ConversationId = IdOf<typeof ConversationKind>;

/** A conversation thing's name, the same for each: an Admin of a place below may count such rows. */
export const THING_NAME = "Conversation";

const Id = str({ min: 1, max: 100 });
const Sealed = str({ min: 1, max: 1000 });

const Signed = obj({ by: Id, signature: Sealed });

/** What a device says of itself as it asks to be let in. */
export const NewDevice = obj({
	id: Id,
	sign: Sealed,
	seal: Sealed,
	name: str({ min: 1, max: 100 }),
	kind: oneOf("browser", "code"),
	/** A recovery code's signature of the list's first device. */
	root: opt(Sealed),
});

/** A device's row (devices.ts's `Device`). */
export const DeviceRow = obj({
	id: str(),
	sign: str(),
	seal: str(),
	name: str(),
	kind: oneOf("browser", "code"),
	at: num(),
	letIn: opt(Signed),
	takenOut: opt(Signed),
	refused: opt(bool()),
	root: opt(str()),
});

/** Conversation key `n`, sealed for `device` and signed by `by`. */
export const Box = obj({ n: int({ min: 1 }), device: Id, box: Sealed, by: Id, signature: Sealed });
export type Box = Static<typeof Box>;

/** At most this many boxes in one call. */
export const BOXES_MAX = 500;

export const Contact = obj({
	thing: ThingId,
	/** Where the thing lives: part of its address. */
	place: WorkspaceId,
	/** Whether the reader added the other: lets in their devices, may remove the conversation. */
	host: bool(),
	/** The other's name, or the one they were invited by. */
	name: str(),
	/** The other; none while invited. */
	person: opt(PersonId),
	/** The other has this Pi open. */
	here: bool(),
	unread: bool(),
	/** Devices of the other's that ask to be let in; for the host alone. */
	waiting: int(),
	/**
	 * There is something a page of the reader's does without them: for the host, a device that is in lacks a key; for the
	 * guest, none of theirs has come into the conversation yet.
	 */
	lacks: bool(),
	/** When something was last said, or the contact was made. */
	at: num(),
});
export type Contact = Static<typeof Contact>;

/** The longest text sent on to an agent chat. */
export const PASS_MAX = 40_000;

const LetIn = obj({ device: Id, by: Id, signature: Sealed });

/**
 * This Pi's contacts as the person holding it has them, and their own devices as a host. For every signed-in person;
 * adding and removing are an owner's.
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
		/** The person's own devices, the same for every conversation they host. */
		own: arr(DeviceRow),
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
		/** Adds a device to the person's own list: the first one, or one that asks. */
		enter: method(obj({ device: NewDevice, letIn: opt(Signed) })),
		let: method(LetIn),
		takeOut: method(LetIn),
		refuse: method(obj({ device: Id })),
		/** Puts `text`, chosen and maybe changed by the person, into agent chat `chat` as their own message. */
		pass: method(obj({ chat: WorkspaceId, text: str({ min: 1, max: PASS_MAX }), requestId: Id })),
		/** Forgets the person's own devices and begins with `device`. */
		startOver: method(obj({ device: NewDevice })),
	},
});

/** The most characters a message has once sealed, its pictures' names among them. */
export const BODY_MAX = 120_000;

/** A message as the server keeps it. */
export const Said = obj({
	seq: int(),
	id: str(),
	at: num(),
	n: int(),
	device: str(),
	body: str(),
	signature: str(),
});
export type Said = Static<typeof Said>;

export const PICTURE_MAX = 10 * 1024 * 1024;
/** A picture goes in pieces of this size: a message above 1 MiB from a page closes its link. */
export const PIECE = 384 * 1024;
export const PICTURES_MAX = 10;
export const PAGE = 50;

/** One conversation, for its two people. `devices.guest` is its own list; `devices.host` the host's, as `Contacts.own`. */
export const Conversation = talkPlugin.remote("conversation-of", {
	version: 1,
	params: { thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		about: obj({ host: PersonId, guest: opt(PersonId), names: obj({ host: str(), guest: str() }) }),
		devices: obj({ host: arr(DeviceRow), guest: arr(DeviceRow) }),
		boxes: arr(Box),
		/** The newest message's number; 0: none. */
		last: int(),
	},
	methods: {
		/** The guest's device asks to be let in, or is the first. */
		enter: method(obj({ device: NewDevice })),
		/** The host's: lets a device of the guest's in, takes it out, or says it is not theirs. */
		let: method(LetIn),
		takeOut: method(LetIn),
		refuse: method(obj({ device: Id })),
		/** Key `n`, a new one, sealed for every device that is in; refused (`false`) where it is not the next. */
		putKey: method(obj({ n: int({ min: 1 }), boxes: arr(Box, { min: 1, max: BOXES_MAX }) }), bool()),
		/** Keys that are there, sealed for devices that lack them. */
		putBoxes: method(obj({ boxes: arr(Box, { min: 1, max: BOXES_MAX }) })),
		say: method(
			obj({
				id: Id,
				n: int({ min: 1 }),
				device: Id,
				body: str({ min: 1, max: BODY_MAX }),
				signature: Sealed,
				pictures: arr(Id, { max: PICTURES_MAX }),
			}),
			// `null`: not under the newest key, or a taken out device has that one.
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
