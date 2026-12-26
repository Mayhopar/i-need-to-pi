import assert from "node:assert/strict";
import { it } from "node:test";
import { NAME_MAX } from "@earendil-works/pi-roam/v1";
import { pickedOf, projectName } from "../folder-window.ts";

it("reads what the window's script printed", () => {
	assert.deepEqual(pickedOf('"/Users/me/Projects/webshop"\n'), { kind: "folder", path: "/Users/me/Projects/webshop" });
	assert.deepEqual(pickedOf('"/Users/me/Größe \\"neu\\""\n'), { kind: "folder", path: '/Users/me/Größe "neu"' });
	assert.deepEqual(pickedOf("null\n"), { kind: "cancelled" });
	// Anything else is no answer of the person's: never a folder, never a silent cancel.
	for (const out of ["", "undefined\n", '""\n', '"webshop"\n', "1\n", "{}\n"])
		assert.equal(pickedOf(out).kind, "failed", JSON.stringify(out));
});

it("names a project after its folder", () => {
	assert.equal(projectName("/Users/me/Projects/webshop"), "webshop");
	assert.equal(projectName("/Users/me/My shop/"), "My shop");
	assert.equal(projectName("/"), "/");
	assert.equal(projectName(`/tmp/${"x".repeat(250)}`).length, NAME_MAX);
});
