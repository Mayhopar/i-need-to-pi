// The agents' task tools (`local__tasks__tools__list`, `__add`, `__move`, `__update`, `__remove`), behind code mode,
// given through the tasks tools thing in effect, each while its switch is on (as Pi's docs tools are). Each call holds
// the server's board for that call alone, as the session's worker.

import { agentTool, arr, defineFacet, described, obj, opt } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { COLUMNS, PRIORITIES } from "./cards.ts";
import { Board, Card, Column, TaskId } from "./contract.ts";
import { AddArgs, TASKS_SWITCHES, TasksToolsKind, UpdateArgs } from "./own.ts";

const tool = (verb: (typeof TASKS_SWITCHES)[number]) => agentTool(TasksToolsKind.name, verb);

/** The namespace's one line in every request. */
const DESCRIPTION =
	"Tasks: this Pi's task board (Backlog, In progress, Blocked, Review, Done), shared with its people.";

/** What every task tool needs, on demand (`api("local__tasks__tools")`); under code mode's 400 characters. */
const INSTRUCTIONS =
	"Tasks are standalone, not sessions: never pass a session id as a task id. List before adding, so no task is " +
	"there twice. Touch only tasks of your own work. in-progress when you start, blocked when waiting on something " +
	"you need, review when ready for review, done only when the task is complete: a turn ending is not done.";

/** Where a task's id comes from, as the tools' descriptions say it. */
const TASK_FROM = `\`task\` from ${tool("list")} (a row's \`id\`) or ${tool("add")}'s answer`;

const COLUMN_WORDS = COLUMNS.join(", ");
const TaskArg = described(TaskId, "The task's id.");
const ColumnArg = described(Column, `The column: ${COLUMN_WORDS}.`);

export default defineFacet((_host, self) => {
	switchedTools(self, TasksToolsKind, [list(), add(), move(), update(), remove()]);
	switchesTools(self, TasksToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: TASKS_SWITCHES,
		seed: "Tasks",
	});
});

function list() {
	return defineTool({
		name: tool("list"),
		description:
			"Lists the board's tasks in the order they were made, each with its id, title, description, priority, column " +
			"and when it was made (`createdAt`, milliseconds); a task that started a session names it (`session`, the " +
			"session's workspace id; `unsent` while it waits for its first message); one a person planned says when " +
			"(`plan`: `start` in epoch milliseconds, `minutes` long; it starts nothing by itself, and only people set " +
			"it). `column` lists one column only; return only what you need.",
		parameters: obj({ column: opt(ColumnArg) }),
		structuredOutputSchema: obj({ tasks: arr(Card) }),
		replay: "safe",
		execute: async ({ column }, _api, context) => {
			const tasks = await chord(async (ctx) => (await ctx.get(Board, {})).list({}, ctx), context);
			return answered({ tasks: column === undefined ? tasks : tasks.filter((task) => task.column === column) });
		},
	});
}

function add() {
	return defineTool({
		name: tool("add"),
		description:
			"Adds a task: a `title`, and where they differ from the defaults a plain-text `description`, a `priority` " +
			`(${PRIORITIES.join(", ")}; default none) and the \`column\` it starts in (default backlog). Answers the task ` +
			"with its id.",
		parameters: AddArgs,
		structuredOutputSchema: Card,
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(Board, {})).add(args, ctx), context)),
	});
}

function move() {
	return defineTool({
		name: tool("move"),
		description: `Moves a task (${TASK_FROM}) to \`column\`. Moving a task starts or messages no agent. Answers the task.`,
		parameters: obj({ task: TaskArg, column: ColumnArg }),
		structuredOutputSchema: Card,
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(Board, {})).move(args, ctx), context)),
	});
}

function update() {
	return defineTool({
		name: tool("update"),
		description:
			`Changes a task's (${TASK_FROM}) \`title\`, \`description\` or \`priority\` (${PRIORITIES.join(", ")}): only ` +
			`the ones given; the others stay. Its column is ${tool("move")}'s. Answers the task.`,
		parameters: UpdateArgs,
		structuredOutputSchema: Card,
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(Board, {})).update(args, ctx), context)),
	});
}

function remove() {
	return defineTool({
		name: tool("remove"),
		description: `Deletes a task (${TASK_FROM}) for good. Only when a person asked for it.`,
		parameters: obj({ task: TaskArg }),
		structuredOutputSchema: obj({}),
		execute: async (args, _api, context) => {
			await chord(async (ctx) => (await ctx.get(Board, {})).remove(args, ctx), context);
			return answered({});
		},
	});
}
