import assert from "node:assert/strict";
import { it } from "node:test";
import { doorDoes, doorPressed, Sides, scopeOf } from "../door.ts";

it("says what a press of the title bar's button does", () => {
	// A session shows in Coding: its pane beside the chat, opened, or closed while it shows.
	assert.equal(doorDoes({ inGraph: false, session: true, pane: false }), "open");
	assert.equal(doorDoes({ inGraph: false, session: true, pane: true }), "close");
	// No session: the full-screen graph, and from it the way back, also with a session beside the graph.
	assert.equal(doorDoes({ inGraph: false, session: false, pane: false }), "app");
	assert.equal(doorDoes({ inGraph: true, session: false, pane: false }), "back");
	assert.equal(doorDoes({ inGraph: true, session: true, pane: true }), "back");
});

it("reads pressed while the graph shows, as a pane or whole", () => {
	assert.equal(doorPressed({ inGraph: false, session: true, pane: false }), false);
	assert.equal(doorPressed({ inGraph: false, session: true, pane: true }), true);
	assert.equal(doorPressed({ inGraph: true, session: false, pane: false }), true);
});

it("reads the pane's kept scope, this session unless all was chosen", () => {
	assert.equal(scopeOf("all"), "all");
	assert.equal(scopeOf("session"), "session");
	assert.equal(scopeOf(null), "session");
	assert.equal(scopeOf("everything"), "session");
});

it("keeps what the session's area on the page can do, and tells its readers", () => {
	const sides = new Sides();
	let told = 0;
	const stop = sides.subscribe(() => told++);
	assert.deepEqual(sides.now(), { session: false, pane: false });
	const opened: string[] = [];
	const gone = sides.opener(() => opened.push("open"));
	assert.deepEqual(sides.now(), { session: true, pane: false });
	sides.open();
	const unshown = sides.shown(() => opened.push("close"));
	assert.deepEqual(sides.now(), { session: true, pane: true });
	sides.close();
	assert.deepEqual(opened, ["open", "close"]);
	// One object while nothing changes: a reader renders only on a change.
	assert.equal(sides.now(), sides.now());
	unshown();
	gone();
	assert.deepEqual(sides.now(), { session: false, pane: false });
	assert.equal(told, 4);
	stop();
	sides.opener(() => {})();
	assert.equal(told, 4);
});
