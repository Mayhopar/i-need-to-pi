// The panel's plain rules: addresses, states, tabs, errors in words, sizes.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { BrowserState, Region } from "../protocol.ts";
import {
	addressOf,
	cardPlace,
	dragged,
	drawnSize,
	drawsTabs,
	firstLine,
	fullAddress,
	type Note,
	outlined,
	pinPlaces,
	placeNow,
	shortAddress,
	shownOf,
	sizeOf,
	troubleOf,
} from "../rules.ts";
import { serverErrors } from "./kit.ts";

const state = (urls: readonly string[], more: Partial<BrowserState> = {}): BrowserState => ({
	tabs: urls.map((url, at) => ({ id: `${at}`, title: "", url })),
	active: urls.length === 0 ? "" : `${urls.length - 1}`,
	fitPane: true,
	viewport: { width: 500, height: 700 },
	control: "idle",
	revision: 1,
	...more,
});

test("an address typed without its beginning gets the right one", () => {
	for (const [typed, meant] of [
		["localhost:5173", "http://localhost:5173"],
		[" localhost ", "http://localhost"],
		["shop.localhost:3000/a", "http://shop.localhost:3000/a"],
		["127.0.0.1:80", "http://127.0.0.1:80"],
		["[::1]:3000", "http://[::1]:3000"],
		["localhost.example.com", "https://localhost.example.com"],
		["pi.dev", "https://pi.dev"],
		["http://pi.dev", "http://pi.dev"],
		["about:blank", "about:blank"],
	] as const)
		assert.equal(addressOf(typed), meant);
});

test("an address is shown without what every address has", () => {
	assert.equal(shortAddress("http://localhost:5173/"), "localhost:5173");
	assert.equal(shortAddress("https://pi.dev/docs/"), "pi.dev/docs/");
	assert.equal(shortAddress("about:blank"), "");
	assert.equal(shortAddress("chrome-error://chromewebdata/"), "");
	assert.equal(fullAddress("http://localhost:5173/"), "http://localhost:5173/");
});

test("each answer of the server is one state of the panel", () => {
	const page = state(["http://localhost/"]);
	assert.equal(shownOf(undefined, undefined), "starting");
	assert.equal(shownOf({ state: page }, "away"), "trouble");
	assert.equal(shownOf({ refused: "shared" }, undefined), "refused");
	assert.equal(shownOf({ installation: { kind: "missing" } }, undefined), "missing");
	assert.equal(shownOf({ installation: { kind: "failed", why: "disk" } }, undefined), "failed");
	assert.equal(shownOf({ state: state([]) }, undefined), "blank");
	assert.equal(shownOf({ state: state(["about:blank"]) }, undefined), "blank");
	assert.equal(shownOf({ state: { ...page, ended: { why: "crash" } } }, undefined), "ended");
	assert.equal(shownOf({ state: page }, undefined), "page");
});

test("tabs are drawn when there is a choice", () => {
	assert.equal(drawsTabs(state(["http://a/"])), false);
	assert.equal(drawsTabs(state(["http://a/", "http://b/"])), true);
	assert.equal(drawsTabs(state(["http://a/"], { ended: { why: "crash" } })), true);
	assert.equal(drawsTabs(state([], { ended: { why: "idle" } })), false);
});

test("an error is told in words, never in a program's own", () => {
	assert.equal(troubleOf("page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:1/"), "noAnswer");
	assert.equal(troubleOf("page.goto: net::ERR_NAME_NOT_RESOLVED at https://nope/"), "noAddress");
	assert.equal(troubleOf("page.goto: Timeout 30000ms exceeded."), "tooLong");
	assert.equal(troubleOf("EEXIST: file already exists, open '/a/b'"), "fileThere");
	assert.equal(troubleOf("ENOENT: no such file or directory, realpath '/a/b'"), "noFile");
	for (const [reason, trouble] of [
		["page.goto: net::ERR_SSL_PROTOCOL_ERROR at https://0.0.0.0:3000/", "notSecure"],
		["page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://localhost/", "notTrusted"],
		["page.goto: net::ERR_TOO_MANY_REDIRECTS at http://localhost/loop", "inCircles"],
		["page.goto: net::ERR_UNSAFE_PORT at http://localhost:1/", "blockedPort"],
		["page.goto: net::ERR_INTERNET_DISCONNECTED at https://pi.dev/", "offline"],
		["page.goto: net::ERR_SOMETHING_NEW at https://pi.dev/", "notOpened"],
		["page.goto: Download is starting\nCall log:\n  - navigating", "isFile"],
		["File must be inside the project folder", "outside"],
		["Upload a regular file", "outside"],
		["locator.setInputFiles: Error: Node is not an HTMLInputElement", "notField"],
		["locator.setInputFiles: Error: strict mode violation: locator('p') resolved to 4 elements:", "notOne"],
		['locator.click: Unexpected token "#" while parsing css selector "##".', "notPart"],
		['locator.click: Unknown engine "nosuch" while parsing selector nosuch=1', "notPart"],
		["Something nobody thought of", "notDone"],
	] as const)
		assert.equal(troubleOf(reason), trouble, reason);
	assert.equal(firstLine("Error: locator.click: No such thing\nCall log:\n  - waiting"), "No such thing");
});

test("a page is drawn in its size if there is room, else smaller", () => {
	assert.deepEqual(drawnSize({ width: 390, height: 844 }, { width: 1000, height: 1000 }, 12), {
		width: 390,
		height: 844,
	});
	assert.deepEqual(drawnSize({ width: 1000, height: 500 }, { width: 520, height: 900 }, 10), {
		width: 500,
		height: 250,
	});
	assert.equal(sizeOf("390", "x"), undefined);
	assert.equal(sizeOf("99", "800"), undefined);
	assert.deepEqual(sizeOf("390", "844"), { width: 390, height: 844 });
});

test("a test server's wait for the Radius it was started without is no error, and any other is", () => {
	const waits = (kind: string, waitingFor: string) => ({ kind: "host", error: { kind, waitingFor } });
	const radius = [
		waits("unbound_long", "registry pi.radius.access"),
		waits("parked_long", "registry pi.radius.access"),
	];
	const others = [waits("parked_long", "registry forktheseguys.browser.runtime"), { kind: "page" }];
	const server = { errors: [...radius, ...others] } as unknown as TestServer;
	assert.deepEqual(serverErrors(server), others);
});

test("a press is a point and a drag an area, whichever way it goes", () => {
	assert.equal(dragged({ x: 10, y: 10 }, { x: 13, y: 60 }), undefined);
	assert.deepEqual(dragged({ x: 50, y: 60 }, { x: 10, y: 20 }), { x: 10, y: 20, width: 40, height: 40 });
});

test("a comment's place moves with its element, and is only on its own tab, address and size", () => {
	const url = "http://localhost/";
	const region = { x: 10, y: 100, width: 50, height: 20 };
	const annotation = { url, region, viewport: { width: 500, height: 700 }, scroll: { x: 0, y: 40 } };
	const note: Note = {
		id: 1,
		tab: "0",
		annotation: { ...annotation, screenshot: "", comment: "" },
		anchor: { selector: "#a", at: { x: 0, y: 90 } },
	};
	const place = (more: Partial<BrowserState>) => placeNow(note, state([url], more));
	// Until the page says where its element is, its scroll does.
	assert.deepEqual(place({ scroll: { x: 0, y: 70 } }), { ...region, y: 70 });
	const view = { x: 0, y: 0, width: 500, height: 700 };
	const seen = (x: number, y: number, view: Region) =>
		place({ scroll: { x: 0, y: 70 }, places: { "#a": { x, y, view } } });
	assert.deepEqual(seen(5, 90, view), { ...region, x: 15 });
	// In a list that scrolls by itself: what of it is seen there, if anything is.
	assert.deepEqual(seen(0, 90, { ...view, y: 110 }), { ...region, y: 110, height: 10 });
	assert.equal(seen(0, 90, { ...view, y: 120 }), undefined);
	assert.equal(place({ places: { "#a": null } }), undefined);
	// Its frame shows another page.
	assert.equal(place({ places: { "#a": { x: 0, y: 90, view, frame: `${url}two` } } }), undefined);
	// A flat line is something to point at too.
	const line = { ...note, annotation: { ...note.annotation, region: { ...region, height: 0 } } };
	const at = placeNow(line, state([url], { places: { "#a": { x: 0, y: 90, view } } }));
	assert.deepEqual(at, { ...region, y: 96, height: 8 });
	assert.equal(place({ viewport: { width: 501, height: 700 } }), undefined);
	assert.equal(placeNow(note, state([`${url}two`])), undefined);
	assert.equal(placeNow(note, state([url, url])), undefined);
});

test("outlines and pins stay in view, and no pin lies on another", () => {
	const view = { width: 300, height: 200 };
	assert.deepEqual(outlined({ x: -50, y: -50, width: 900, height: 900 }, 0.5, view), {
		x: 4,
		y: 4,
		width: 292,
		height: 192,
	});
	assert.equal(outlined({ x: 0, y: 500, width: 10, height: 10 }, 1, view), undefined);
	const corner = { x: 290, y: 190, width: 5, height: 5 };
	const pins = pinPlaces([corner, corner, corner], view);
	for (const [index, { x, y }] of pins.entries()) {
		assert.ok(x >= 0 && x + 22 <= view.width && y >= 0 && y + 22 <= view.height, JSON.stringify(pins));
		assert.ok(!pins.slice(0, index).some((other) => Math.abs(other.x - x) < 22 && Math.abs(other.y - y) < 22));
	}
});

test("the card stands beside its place and inside the stage, or along its foot", () => {
	const room = { width: 700, height: 600 };
	const places: Region[] = [0, 200, 400, 560].flatMap((y) =>
		[0, 300, 640].flatMap((x) => [20, 400, 700].map((width) => ({ x, y, width, height: 40 }))),
	);
	for (const place of places) {
		const at = cardPlace(place, room) ?? assert.fail("no place");
		const top = at.top ?? room.height - (at.bottom ?? 0) - 184;
		assert.ok(at.left >= 8 && at.left + 272 <= 692 && top >= 8 && top + 184 <= 592, JSON.stringify({ place, at }));
	}
	assert.equal(cardPlace(undefined, room), undefined);
	assert.equal(cardPlace({ x: 0, y: 0, width: 20, height: 20 }, { width: 316, height: 700 }), undefined);
});
