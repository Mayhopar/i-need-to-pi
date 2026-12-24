import assert from "node:assert/strict";
import { it } from "node:test";
import { drawsApp, wayBack } from "../back.ts";

const APP = "local.graph.app";

it("tells an address the graph app draws", () => {
	assert.equal(drawsApp("/?app=local.graph.app", APP), true);
	assert.equal(drawsApp("/w/a/b?app=local.graph.app&modal=x", APP), true);
	assert.equal(drawsApp("/w/a/b?app=pi.coding.app", APP), false);
	assert.equal(drawsApp("/w/a/b", APP), false);
	// Another app whose id only starts the same.
	assert.equal(drawsApp("/?app=local.graph.app2", APP), false);
});

it("goes back to where the person was, else home", () => {
	assert.equal(wayBack("/w/a/b/-/~side/x?app=pi.coding.app", APP), "/w/a/b/-/~side/x?app=pi.coding.app");
	assert.equal(wayBack(null, APP), "/");
	// Never to the graph itself (it was opened from within), nor to anything that is no path of this page.
	assert.equal(wayBack("/w/a?app=local.graph.app", APP), "/");
	assert.equal(wayBack("//evil.example/x", APP), "/");
	assert.equal(wayBack("https://evil.example/x", APP), "/");
	assert.equal(wayBack("", APP), "/");
});
