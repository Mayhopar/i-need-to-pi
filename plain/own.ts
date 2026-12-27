// What the plugin's facets share: the designs of a chat's folder and one design's file, as a panel holds them, the address of
// the page plain runs on, and the agent tools kind.

import {
	arr,
	FolderPath,
	int,
	lit,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { plainPlugin } from "./plugin.ts";

/** The folder of the designs, in the folder a chat works in. */
export const DESIGNS_FOLDER = "designs";

/** The largest design, in UTF-8 bytes (8 MiB): room for a few pasted pictures, which a design holds itself. */
export const DESIGN_BYTES_MAX = 8 * 1024 * 1024;

/**
 * The most UTF-16 units of a text in one message: a page's message above 1 MiB cuts its connection to Pi, and a unit takes
 * up to 6 bytes there.
 */
export const PIECE_MAX = 128 * 1024;

/** The most designs a list shows. */
export const DESIGNS_MAX = 500;

/** The page plain runs on, which the panel frames. It holds plain alone: no design and nothing of Pi's. */
export const EDITOR_PATH = plainPlugin.route("editor");

/** A design's file: a name in the designs' folder, never a path. */
export const DesignFile = str({ min: 6, max: 255, pattern: "^(?!\\.)[^/\\\\\\x00-\\x1f]+\\.html$" });

const WHERE = { session: SessionId, machine: MachineId, folder: FolderPath };

/** A design in the list: its file, and when it changed (epoch milliseconds). */
const Listed = obj({ file: DesignFile, modified: num() });
export type Listed = Static<typeof Listed>;
export type Found = { readonly kind: "designs"; readonly designs: Listed[] } | { readonly kind: "linked" };

/**
 * The designs in `folder` of `machine`, for a person who may use that machine in the session: the files, the last changed
 * first, followed.
 */
export const Designs = plainPlugin.remote("designs", {
	version: 1,
	params: WHERE,
	hostAddress: () => Server(),
	admission: obj({}),
	/** `linked`: the designs' folder is a link to another one, which the panel doesn't go through. */
	state: { found: union([obj({ kind: lit("designs"), designs: arr(Listed) }), obj({ kind: lit("linked") })]) },
	methods: {
		/** Makes an empty design named `name`; refused for a name a file can't have and for one that is there. */
		make: method(obj({ name: str({ max: 255 }) }), obj({ file: DesignFile })),
	},
});

/** A design's content (`sync.ts`'s `Content`). */
const Loaded = union([
	obj({ kind: lit("text"), at: num(), text: str() }),
	obj({ kind: oneOf("gone", "too-large"), at: num() }),
]);

/** One save's pieces, by a name of its own. */
const Upload = str({ min: 1, max: 64 });

/** What became of a save (`sync.ts`'s `Saved`). */
const Answer = union([obj({ kind: lit("saved"), at: num() }), obj({ kind: oneOf("changed", "too-large") })]);

/**
 * One design's file as one open panel (`pane`) has it, admitted as `Designs` is. `at` is the file's version: it rises
 * when anyone but this panel changes the file, also after a restart of Pi.
 */
export const Design = plainPlugin.remote("design", {
	version: 1,
	params: { ...WHERE, file: DesignFile, pane: str({ min: 1, max: 64 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { at: num() },
	methods: {
		load: method(obj({}), Loaded),
		/** A piece of a coming save's text, in order; another `upload` lets go of the pieces of the one before. */
		piece: method(obj({ upload: Upload, text: str({ max: PIECE_MAX }) })),
		/**
		 * Replaces `start` to `end` (UTF-16 units) of the text at version `at` by `text`, after the `pieces` sent for it
		 * where it has some, and writes the file whole. Writes nothing where the file is at another version by now;
		 * refused where a piece is missing.
		 */
		save: method(
			obj({
				at: num(),
				start: int({ min: 0 }),
				end: int({ min: 0 }),
				text: str({ max: PIECE_MAX }),
				pieces: opt(obj({ upload: Upload, count: int({ min: 1 }) })),
			}),
			Answer,
		),
	},
});

/** The agents' tools, one switch each. */
export const PLAIN_SWITCHES = ["check"] as const;

/** The agent tools kind: one seeded in Pi, so every session's agents get the tool unless a place switches it off. */
export const PlainToolsKind = plainPlugin.thing("tools", toolSwitches(PLAIN_SWITCHES, "Plain"));
