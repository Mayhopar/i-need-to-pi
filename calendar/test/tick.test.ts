import assert from "node:assert/strict";
import { it } from "node:test";
import { tickedColumn } from "../tick.ts";

it("ticks a task from any column to done", () => {
	for (const column of ["backlog", "in-progress", "blocked", "review"])
		assert.equal(tickedColumn(column, undefined), "done");
	assert.equal(tickedColumn("review", "blocked"), "done");
});

it("takes a done task back to the column it was ticked from", () => {
	assert.equal(tickedColumn("done", "review"), "review");
	assert.equal(tickedColumn("done", "in-progress"), "in-progress");
});

it("takes a done task this page never saw elsewhere to the backlog", () => {
	assert.equal(tickedColumn("done", undefined), "backlog");
	assert.equal(tickedColumn("done", "done"), "backlog");
});
