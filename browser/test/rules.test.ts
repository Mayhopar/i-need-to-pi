// The panel's plain rules: addresses, states, tabs, errors in words, sizes.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { BrowserState } from "../protocol.ts";
import {
	addressOf,
	drawnSize,
	drawsTabs,
	firstLine,
	fullAddress,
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
