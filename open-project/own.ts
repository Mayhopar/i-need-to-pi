// What the plugin's facets share: the object the owners' pages open the Mac's folder window through.

import { lit, method, nul, obj, Server, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { openProjectPlugin } from "./plugin.ts";

/** How a window ended without a folder: cancelled, or none could be shown where the reader would see it. */
const Without = [obj({ kind: lit("cancelled") }), obj({ kind: lit("noWindow") })] as const;

/** How an open ended: in a project (made, or the folder's own; as the page names a place it opens), or without. */
export const Opened = union([obj({ kind: lit("workspace"), workspace: WorkspaceId }), ...Without]);

/** How a pick ended: with a folder on the Mac Pi runs on, or without. */
export const PickedFolder = union([obj({ kind: lit("folder"), location: Location }), ...Without]);

/**
 * The folder window of the Mac Pi runs on, for the Pi's owners. Each method shows it and waits for the person. One
 * window at a time: a second call ends the first as cancelled. An aborted call closes its window.
 */
export const FolderWindow = openProjectPlugin.remote("folder-window", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Answers the project of the folder picked, made below `workspace` where they have none. */
		open: method(obj({ workspace: WorkspaceId }), Opened),
		/**
		 * Answers the folder picked as a location for `workspace`'s chats. `at` is the machine they work on now (`null`:
		 * this one): on another machine there is no window, its folders aren't here.
		 */
		pick: method(obj({ workspace: WorkspaceId, at: union([MachineId, nul()]) }), PickedFolder),
	},
});
