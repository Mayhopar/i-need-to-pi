import assert from "node:assert/strict";
import { it } from "node:test";
import { Areas } from "../areas.ts";

it("answers the area linked last, and the one before once that goes", () => {
	const areas = new Areas<string>();
	const [a, b] = [{}, {}];
	let told = 0;
	areas.subscribe(() => told++);
	assert.equal(areas.now().link, undefined);
	const unlinkA = areas.link(a, "a's tabs", ["side:x"]);
	const unlinkB = areas.link(b, "b's tabs", []);
	assert.equal(areas.now().link?.tabs, "b's tabs");
	assert.equal(told, 2);
	unlinkB();
	assert.deepEqual(areas.now().link, { key: a, tabs: "a's tabs", visible: ["side:x"] });
	assert.equal(areas.linked(a), true);
	assert.equal(areas.linked(b), false);
	unlinkA();
	// Taken back twice: once.
	unlinkA();
	assert.equal(areas.now().link, undefined);
	assert.equal(told, 4);
});

it("keeps an area linked while any of its parts links it", () => {
	const areas = new Areas<string>();
	const a = {};
	const first = areas.link(a, "old", []);
	const second = areas.link(a, "new", []);
	first();
	assert.equal(areas.linked(a), true);
	assert.equal(areas.now().link?.tabs, "new");
	second();
	assert.equal(areas.linked(a), false);
});

it("keeps what the person hid by area, also while nothing links it", () => {
	const areas = new Areas<string>();
	const [a, b] = [{}, {}];
	const unlink = areas.link(a, "tabs", []);
	areas.hide(a, "hiding");
	assert.equal(areas.now().hidden, "hiding");
	areas.hide(a, "hidden");
	assert.equal(areas.now().hidden, "hidden");
	// Another area linked later is not hidden; the first one still is.
	const unlinkB = areas.link(b, "b", []);
	assert.equal(areas.now().hidden, undefined);
	unlinkB();
	unlink();
	assert.equal(areas.now().hidden, undefined);
	areas.link(a, "tabs again", []);
	assert.equal(areas.now().hidden, "hidden");
	let told = 0;
	areas.subscribe(() => told++);
	areas.hide(a, "hidden");
	assert.equal(told, 0);
	areas.hide(a, undefined);
	assert.equal(told, 1);
	assert.equal(areas.hiddenOf(a), undefined);
});

it("answers the opener of the session frame mounted last", () => {
	const areas = new Areas<string>();
	const calls: string[] = [];
	const off = areas.opener(() => calls.push("first"));
	areas.opener(() => calls.push("second"));
	areas.now().opener?.();
	off();
	areas.now().opener?.();
	assert.deepEqual(calls, ["second", "second"]);
});
