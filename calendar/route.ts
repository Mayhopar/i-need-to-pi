// What the calendar's piece of the address holds: the open task or automation, or nothing for the calendar itself.

import { checkValue, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { TaskId } from "../tasks/contract.ts";

/** What is open in the calendar's tab: a task of the board, or an automation in the chat it lives in. */
export type Open =
	| { readonly kind: "task"; readonly task: TaskId }
	| { readonly kind: "automation"; readonly workspace: WorkspaceId; readonly thing: ThingId };

export const route: RouteShape<Open | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		const value = openOf(segments);
		return value && { value, inner: [] };
	},
	format: (open) => {
		if (open === undefined) return [];
		return open.kind === "task" ? [open.kind, open.task] : [open.kind, open.workspace, open.thing];
	},
};

/** What the segments name, checked: anyone can write an address. */
function openOf([kind, ...ids]: readonly string[]): Open | undefined {
	if (ids.includes("")) return undefined;
	if (kind === "task" && ids.length === 1) {
		const [task] = ids;
		return checkValue(TaskId, task) === undefined ? { kind, task: task as TaskId } : undefined;
	}
	if (kind === "automation" && ids.length === 2) {
		const [workspace, thing] = ids;
		if (checkValue(WorkspaceId, workspace) !== undefined || checkValue(ThingId, thing) !== undefined)
			return undefined;
		return { kind, workspace: workspace as WorkspaceId, thing: thing as ThingId };
	}
	return undefined;
}
