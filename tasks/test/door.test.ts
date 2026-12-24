import assert from "node:assert/strict";
import { it } from "node:test";
import { opensBeside } from "../door.ts";

const press = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
const row = "/at/w/pi1/t/thing1?from=pi.coding.app";

it("takes a plain press on the board's own row", () => {
	assert.equal(opensBeside(row, "thing1", press), true);
	assert.equal(opensBeside("http://127.0.0.1:1/at/w/pi1/t/thing1", "thing1", press), true);
});

it("leaves another thing's row, and the board's other addresses, alone", () => {
	assert.equal(opensBeside("/at/w/pi1/t/thing2?from=pi.coding.app", "thing1", press), false);
	assert.equal(opensBeside("/at/w/pi1/t/thing1/settings", "thing1", press), false);
	assert.equal(opensBeside("/at/w/thing1", "thing1", press), false);
	assert.equal(opensBeside("", "thing1", press), false);
});

it("leaves a press meant for a new tab or window alone", () => {
	assert.equal(opensBeside(row, "thing1", { ...press, metaKey: true }), false);
	assert.equal(opensBeside(row, "thing1", { ...press, ctrlKey: true }), false);
	assert.equal(opensBeside(row, "thing1", { ...press, shiftKey: true }), false);
	assert.equal(opensBeside(row, "thing1", { ...press, altKey: true }), false);
	assert.equal(opensBeside(row, "thing1", { ...press, button: 1 }), false);
});
