// What the plugin's facets share: the object the owners' pages open the Mac's folder window through.

import { lit, method, obj, Server, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { openProjectPlugin } from "./plugin.ts";

/** How an open ended: in a project (made, or the folder's own), cancelled, or with no window to pick in. */
export const Opened = union([
	obj({ kind: lit("project"), workspace: WorkspaceId }),
	obj({ kind: lit("cancelled") }),
	obj({ kind: lit("noWindow") }),
]);

/** Opens a project from the folder window of the Mac Pi runs on, for the Pi's owners. */
export const FolderWindow = openProjectPlugin.remote("folder-window", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * Shows the window and waits for the person; then the project of the folder they picked, made below `workspace`
		 * where they have none. One window at a time: a second open ends the first as cancelled. Aborted, it closes.
		 */
		open: method(obj({ workspace: WorkspaceId }), Opened),
	},
});
