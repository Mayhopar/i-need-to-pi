import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { TaskId } from "../../tasks/contract.ts";
import { type Open, route } from "../route.ts";

const parsed = (...segments: string[]) => route.parse(segments);

it("has no piece for the calendar itself", () => {
	assert.deepEqual(route.format(undefined), []);
	assert.deepEqual(parsed(), { value: undefined, inner: [] });
});

it("names an open task and an open automation, there and back", () => {
	const opened: [Open, string[]][] = [
		[{ kind: "task", task: "t1" as TaskId }, ["task", "t1"]],
		[
			{ kind: "automation", workspace: ids.workspace("chat"), thing: ids.thing("news") },
			["automation", ids.workspace("chat"), ids.thing("news")],
		],
	];
	for (const [value, segments] of opened) {
		assert.deepEqual(route.format(value), segments);
		assert.deepEqual(parsed(...segments), { value, inner: [] });
	}
});

it("refuses anything else", () => {
	const [workspace, thing] = [ids.workspace("chat"), ids.thing("news")];
	for (const segments of [
		["task"],
		["task", ""],
		["task", "x".repeat(201)],
		["task", "t1", "more"],
		["automation"],
		["automation", workspace],
		["automation", "", thing],
		["automation", workspace, ""],
		["automation", workspace, thing, "more"],
		[workspace, thing],
		["toString"],
	])
		assert.equal(parsed(...segments), undefined, segments.join("/"));
});
