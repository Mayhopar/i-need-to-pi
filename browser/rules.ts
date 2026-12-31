// The panel's plain rules: what a typed address means, which state the panel is in, what the foot says, and an error in
// words. No page and no Pi in here, so each is tested as it is.

import type { Anchor, Annotation, BrowserState, Point, Region, Reply, Viewport } from "./protocol.ts";

/** The address a person meant: the computer's own without encryption, as dev servers are; everything else with it. */
export function addressOf(typed: string): string {
	const value = typed.trim();
	if (/^(https?:\/\/|about:blank$)/i.test(value)) return value;
	const own = /^(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])([:/?#]|$)/i.test(value);
	return `${own ? "http" : "https"}://${value}`;
}

/** An address in full, for who wants to change it. An empty tab has none, nor has Chromium's own page for a failure. */
export function fullAddress(url: string): string {
	return url === "about:blank" || url.startsWith("chrome-error:") ? "" : url;
}

/** An address as the toolbar shows it while nobody types: without what every address has. */
export function shortAddress(url: string): string {
	return fullAddress(url)
		.replace(/^https?:\/\//i, "")
		.replace(/^([^/?#]+)\/$/, "$1");
}

/** What the panel draws; the names are the marks tests hold on to. */
export type Shown =
	| "starting"
	| "missing"
	| "downloading"
	| "failed"
	| "blank"
	| "ended"
	| "refused"
	| "trouble"
	| "page";

/** What the panel draws, from the server's last answer, or why there was none. */
export function shownOf(reply: Reply | undefined, trouble: string | undefined): Shown {
	if (trouble !== undefined) return "trouble";
	if (reply?.refused !== undefined) return "refused";
	if (reply?.installation !== undefined) return reply.installation.kind;
	const state = reply?.state;
	if (state === undefined) return "starting";
	if (state.ended !== undefined) return "ended";
	const url = activeTab(state)?.url;
	return url === undefined || url === "about:blank" ? "blank" : "page";
}

export function activeTab(state: BrowserState) {
	return state.tabs.find((tab) => tab.id === state.active);
}

/** Tabs are drawn when there is a choice: two, or one beside a page that stopped. */
export function drawsTabs(state: BrowserState): boolean {
	return state.tabs.length > (state.ended === undefined ? 1 : 0);
}

/** Why something failed, by what Chromium, Playwright or the disk says. The first that fits counts. */
const TROUBLES = [
	["noAnswer", /ERR_CONNECTION_(REFUSED|RESET|CLOSED|FAILED)|ERR_EMPTY_RESPONSE|ERR_ADDRESS_UNREACHABLE/],
	["noAddress", /ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_INVALID|Invalid URL/],
	["notSecure", /ERR_SSL_/],
	["notTrusted", /ERR_CERT_/],
	["inCircles", /ERR_TOO_MANY_REDIRECTS/],
	["blockedPort", /ERR_UNSAFE_PORT/],
	["offline", /ERR_INTERNET_DISCONNECTED/],
	["tooLong", /Timeout \d+ms exceeded|ERR_(CONNECTION_)?TIMED_OUT/],
	["isFile", /Download is starting/],
	["notOpened", /net::ERR_/],
	["fileThere", /^(Error: )?EEXIST\b/],
	["noFile", /^(Error: )?(ENOENT|ENOTDIR)\b/],
	["outside", /File must be inside the project folder|Upload a regular file/],
	["notField", /Node is not an HTMLInputElement/],
	["notOne", /strict mode violation/],
	["notPart", /while parsing (css )?selector|not a valid selector/],
] as const;

/** A failure as the panel tells it: the name of its sentence. Nobody is shown a program's own words for it. */
export type Trouble = (typeof TROUBLES)[number][0] | "notDone";
export function troubleOf(reason: string): Trouble {
	return TROUBLES.find(([, says]) => says.test(reason))?.[0] ?? "notDone";
}

/** The first line of an error, without the name of the call that failed. */
export function firstLine(reason: string): string {
	return (reason.split("\n", 1)[0] ?? "").replace(/^(Error: )+/, "").replace(/^\w+\.\w+: /, "");
}

/** The sizes offered beside the panel's own. */
export const SIZES = {
	phone: { width: 390, height: 844 },
	tablet: { width: 768, height: 1024 },
	desktop: { width: 1280, height: 800 },
} as const satisfies Record<string, Viewport>;

/** A size a person typed, or none if no page can have it. */
export function sizeOf(width: string, height: string): Viewport | undefined {
	const size = { width: Number(width), height: Number(height) };
	const fits = (side: number) => Number.isInteger(side) && side >= 100 && side <= 4096;
	return fits(size.width) && fits(size.height) ? size : undefined;
}

/** How large the page is drawn: the size it has if there is room, else smaller, `edge` free around it. */
export function drawnSize(page: Viewport, room: Viewport, edge: number): Viewport {
	const scale = Math.min(1, (room.width - 2 * edge) / page.width, (room.height - 2 * edge) / page.height);
	return { width: page.width * Math.max(scale, 0), height: page.height * Math.max(scale, 0) };
}

/** What is free around a page of a fixed size. */
const EDGE = 12;

/** Where in the stage the page is drawn. */
export function drawnIn({ viewport, fitPane }: BrowserState, room: Viewport): Region {
	const near = Math.abs(viewport.width - room.width) <= 1 && Math.abs(viewport.height - room.height) <= 1;
	const { width, height } = fitPane && near ? room : drawnSize(viewport, room, fitPane ? 0 : EDGE);
	return { x: (room.width - width) / 2, y: (room.height - height) / 2, width, height };
}

/** A comment and what it is on. */
export type Note = {
	readonly id: number;
	readonly tab: string;
	readonly annotation: Annotation;
	readonly anchor?: Anchor | undefined;
};

/** The area between two points, or none if they are as good as one: then it was a click. */
export function dragged(from: Point, to: Point): Region | undefined {
	const width = Math.abs(from.x - to.x);
	const height = Math.abs(from.y - to.y);
	return width > 3 && height > 3 ? { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width, height } : undefined;
}

/** What of a place is in view. */
function seenOf(place: Region, view: Region): Region | undefined {
	const x = Math.max(place.x, view.x);
	const y = Math.max(place.y, view.y);
	const width = Math.min(place.x + place.width, view.x + view.width) - x;
	const height = Math.min(place.y + place.height, view.y + view.height) - y;
	return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

/** Whether a comment is on what is in front now: its tab, address and size. */
export function isHere({ tab, annotation: { url, viewport } }: Note, state: BrowserState): boolean {
	if (tab !== state.active || url !== activeTab(state)?.url) return false;
	return viewport.width === state.viewport.width && viewport.height === state.viewport.height;
}

/** The least an outline is around: a flat line has no height, and is still something to point at. */
const LEAST = 8;

function around({ x, y, width, height }: Region): Region {
	const [across, down] = [Math.max(LEAST, width), Math.max(LEAST, height)];
	return { x: x - (across - width) / 2, y: y - (down - height) / 2, width: across, height: down };
}

/** Where on the page a comment's place is now, in the page's pixels; none on another tab, address or size, or out of view. */
export function placeNow(note: Note, state: BrowserState): Region | undefined {
	if (!isHere(note, state)) return;
	const { anchor } = note;
	const { scroll } = note.annotation;
	const region = around(note.annotation.region);
	const now = anchor && state.places?.[anchor.selector];
	if (now === null) return;
	if (anchor && now) {
		// The frame it was in shows another page by now.
		if (now.frame !== anchor.frame) return;
		const moved = { ...region, x: region.x + now.x - anchor.at.x, y: region.y + now.y - anchor.at.y };
		return seenOf(moved, now.view);
	}
	return {
		...region,
		x: region.x + (scroll?.x ?? 0) - (state.scroll?.x ?? 0),
		y: region.y + (scroll?.y ?? 0) - (state.scroll?.y ?? 0),
	};
}

/** What an outline keeps from the page's edges, so its rings are seen there too. */
const INSET = 4;

/** A place on the page as it is drawn, `scale` times as large: only what of it is in view, if anything is. */
export function outlined(place: Region, scale: number, view: Viewport): Region | undefined {
	const drawn = { x: place.x * scale, y: place.y * scale, width: place.width * scale, height: place.height * scale };
	return seenOf(drawn, { x: INSET, y: INSET, width: view.width - 2 * INSET, height: view.height - 2 * INSET });
}

/** A pin's size, and the room it wants. */
const PIN = 22;
const PIN_ROOM = PIN + 4;

/** Where the pins stand: on their outline's corner, in view, and none on another. */
export function pinPlaces(outlines: readonly Region[], view: Viewport): Point[] {
	const taken: Point[] = [];
	for (const { x, y } of outlines) {
		const within = (at: number, side: number) => Math.max(INSET, Math.min(side - PIN - INSET, at - PIN / 2));
		const at = { x: within(x, view.width), y: within(y, view.height) };
		const free = () => !taken.some((pin) => Math.abs(pin.x - at.x) < PIN_ROOM && Math.abs(pin.y - at.y) < PIN_ROOM);
		// Row by row from there, and from the top again: a page as full of pins as it can be keeps the last ones where they are.
		const most = Math.ceil(view.width / PIN_ROOM) * Math.ceil(view.height / PIN_ROOM);
		for (let tries = 0; tries < most && !free(); tries++) {
			at.x += PIN_ROOM;
			if (at.x <= view.width - PIN - INSET) continue;
			at.x = INSET;
			at.y += PIN_ROOM;
			if (at.y > view.height - PIN - INSET) at.y = INSET;
		}
		taken.push(at);
	}
	return taken;
}

/** The card's size, and what is free around it. */
const CARD = { width: 272, height: 184 };
const GAP = 12;
const FREE = 8;

/** Where the card stands beside a place in the stage; none: along the stage's foot, as in a narrow or low one. */
export function cardPlace(
	place: Region | undefined,
	room: Viewport,
): { left: number; top?: number; bottom?: number } | undefined {
	if (place === undefined || room.width < 416 || room.height < 2 * CARD.height) return;
	const right = place.x + place.width + GAP;
	const left = place.x - GAP - CARD.width;
	const most = { left: room.width - CARD.width - FREE, top: room.height - CARD.height - FREE };
	const top = Math.max(FREE, Math.min(place.y, most.top));
	if (right <= most.left) return { left: right, top };
	if (left >= FREE) return { left, top };
	const along = Math.max(FREE, Math.min(place.x, most.left));
	const below = place.y + place.height + GAP;
	if (below <= most.top) return { left: along, top: below };
	if (place.y - GAP - CARD.height >= FREE) return { left: along, bottom: room.height - place.y + GAP };
	return { left: most.left, bottom: FREE };
}
