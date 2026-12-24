// The texts Pi itself shows for the plugin: the board's name where Pi lists its kind, its view and its tick, and the agent tools' Settings (their
// title, note and a row per tool). The board's own words are in cards.ts and its components.

import { tasksPlugin } from "./plugin.ts";

export const messages = tasksPlugin.messages({
	en: {
		app: "Tasks",
		view: "Board",
		tickRead: "Open",
		toolsNote: "Agents can read the task board and add, move, change and delete tasks on it.",
		toolsHidden: "Disabled here: agents here and below get no task tools.",
		toolList: "List tasks",
		toolAdd: "Add tasks",
		toolMove: "Move tasks between columns",
		toolUpdate: "Change a task's title, description and priority",
		toolRemove: "Delete tasks",
	},
});
