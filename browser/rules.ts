// The panel's plain rules: what a typed address means, which state the panel is in, what the foot says, and an error in
// words. No page and no Pi in here, so each is tested as it is.

import type { BrowserState, Reply, Viewport } from "./protocol.ts";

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
