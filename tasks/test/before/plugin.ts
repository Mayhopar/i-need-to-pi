// The fixture's own names: the plugin it stands for, and the one call that writes a store's rows as they were. Every
// schema is written out here as version 0.4.0 had it, so a change of the present plugin's can't reach the old store.

import { arr, bool, method, num, obj, plugin, str, WorkspaceId } from "@earendil-works/pi-roam/v1";

export const tasksPlugin = plugin("local.tasks");

export const Stored = obj({
	id: str(),
	title: str(),
	description: str(),
	priority: str(),
	column: str(),
	createdAt: num(),
});

/** By the name and version the old store had: a table belongs to the object that keeps it. */
export const Before = tasksPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		fill: method(
			obj({
				tasks: arr(Stored),
				links: arr(obj({ task: str(), session: WorkspaceId, at: num(), sent: bool() })),
			}),
		),
	},
});
