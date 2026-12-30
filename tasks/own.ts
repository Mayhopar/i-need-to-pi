// What only the plugin's own facets share: the agent tools kind, whose switches say which of the tools a place's agents
// get, and what those tools take. What a task and the board are is in contract.ts.

import { obj, opt } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { Column, Description, Priority, TaskId, Title } from "./contract.ts";
import { tasksPlugin } from "./plugin.ts";

/** What the agents' `add` tool takes: a title, and what else differs from a plain task in the backlog. */
export const AddArgs = obj({
	title: Title,
	description: opt(Description),
	priority: opt(Priority),
	column: opt(Column),
});

/**
 * What the agents' `update` tool takes: the task and only the fields to change (its column is `move`'s, and only a
 * person plans it).
 */
export const UpdateArgs = obj({
	task: TaskId,
	title: opt(Title),
	description: opt(Description),
	priority: opt(Priority),
});

/** The agents' tools, one switch each, in the order Settings shows them. */
export const TASKS_SWITCHES = ["list", "add", "move", "update", "remove"] as const;

/** The agent tools kind: one seeded in Pi, so every session's agents get the tools unless a place switches them off. */
export const TasksToolsKind = tasksPlugin.thing("tools", toolSwitches(TASKS_SWITCHES, "Tasks"));
