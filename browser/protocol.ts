// What the panel, the server and the agents' tools say to each other: the commands, and what comes back.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { arr, int, lit, num, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";

export type Scope = { project: string; conversation: string; folder: string; agent: boolean };
export type Point = { x: number; y: number };
export type Viewport = { width: number; height: number };
export type Region = Point & Viewport;

/** What stands between the person and a browser; absent: nothing. */
export type Installation =
	| { kind: "missing" }
	| { kind: "downloading"; part: "tools" | "chromium"; percent?: number }
	| { kind: "failed"; why: "unreachable" | "changed" | "disk" | "browser" };

/** Why a person is refused. */
export type Refused = "shared" | "folder" | "access";

/** A captured selection. Screenshots and frames use JPEG base64 without a data URL prefix. */
export type Annotation = {
	scroll?: Point;
	url: string;
	viewport: Viewport;
	region: Region;
	screenshot: string;
	element?: string;
	styles?: Record<string, string>;
	comment: string;
};

/**
 * Where an element is, and what of the window shows it: a list that scrolls by itself shows its rows only in its own box. `frame`: the
 * address in the frame it stands in, if it is in one.
 */
export type Place = Point & { view: Region; frame?: string };
export type Anchor = { selector: string; at: Point; frame?: string };

const position = { x: num(), y: num() };
/** The longest selector there is an answer to. */
export const SELECTOR_MAX = 16384;
const selector = str({ min: 1, max: SELECTOR_MAX });
const panel = oneOf("console", "errors", "network");
export type Panel = Static<typeof panel>;

const url = str({ min: 1, max: 65536 });
const tab = { tab: str({ min: 1, max: 128 }) };
const file = { selector, path: str({ max: 4096 }) };
const size = int({ min: 100, max: 4096 });
export const parameters = {
	new: { url: opt(url) },
	navigate: { url },
	switch: tab,
	close: tab,
	back: {},
	forward: {},
	reload: {},
	tabs: {},
	screenshot: {},
	read: {},
	resize: { width: size, height: size },
	click: { selector },
	fill: { selector, text: str() },
	type: { text: str() },
	key: { key: str({ max: 128 }) },
	mouse: { event: oneOf("down", "up", "move", "click"), ...position, button: opt(oneOf("left", "middle", "right")) },
	scroll: { dx: num(), dy: num(), x: opt(num()), y: opt(num()) },
	evaluate: { script: str({ max: 1_000_000 }) },
	diagnostics: { panel },
	inspect: position,
	upload: file,
	download: file,
} as const;

/** How many commented elements the panel asks after at once. */
export const PINS_MAX = 100;

export const Command = union([
	obj({
		action: lit("state"),
		since: opt(int()),
		pane: opt(obj(parameters.resize)),
		pins: opt(arr(selector, { max: PINS_MAX })),
	}),
	obj({ action: oneOf("install", "takeover", "resume", "fit") }),
	obj({ action: lit("annotate"), ...position, width: opt(num()), height: opt(num()) }),
	obj({ action: oneOf("back", "forward", "reload", "tabs", "screenshot", "read") }),
	obj({ action: lit("new"), ...parameters.new }),
	obj({ action: lit("navigate"), ...parameters.navigate }),
	obj({ action: lit("switch"), ...parameters.switch }),
	obj({ action: lit("close"), ...parameters.close }),
	obj({ action: lit("resize"), ...parameters.resize }),
	obj({ action: lit("click"), ...parameters.click }),
	obj({ action: lit("fill"), ...parameters.fill }),
	obj({ action: lit("type"), ...parameters.type }),
	obj({ action: lit("key"), ...parameters.key }),
	obj({ action: lit("mouse"), ...parameters.mouse }),
	obj({ action: lit("scroll"), ...parameters.scroll }),
	obj({ action: lit("evaluate"), ...parameters.evaluate }),
	obj({ action: lit("diagnostics"), ...parameters.diagnostics }),
	obj({ action: lit("inspect"), ...parameters.inspect }),
	obj({ action: lit("upload"), ...parameters.upload }),
	obj({ action: lit("download"), ...parameters.download }),
]);
export type Command = Static<typeof Command>;
export type BrowserState = {
	scroll?: Point;
	tabs: { id: string; title: string; url: string }[];
	active: string;
	fitPane: boolean;
	viewport: Viewport;
	control: "agent" | "human" | "idle";
	revision: number;
	frame?: string;
	/** Where the elements asked after with `pins` are now; null: not on the page, or not drawn. Only for the owner. */
	places?: Record<string, Place | null>;
	/** An address is on its way, the page before it still in front. Only for the owner. */
	loading?: boolean;
	/** The browser closed without being asked to, and the last address of this conversation. Only for the owner. */
	ended?: { why: "crash" | "idle"; url?: string };
};
export type Reply = {
	state?: BrowserState;
	result?: unknown;
	/** Whose lines `result` has, for `diagnostics`. */
	tab?: string;
	annotation?: Annotation;
	/** The element a comment moves with, and where it was. */
	anchor?: Anchor;
	screenshot?: string;
	installation?: Installation;
	refused?: Refused;
};
