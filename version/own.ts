// What the plugin's facets share: a release of the bundle, and the object the owners' pages hear of a new one from.

import { arr, method, nul, obj, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { versionPlugin } from "./plugin.ts";

/** A version of the bundle and the first lines of what changed up to it. */
export const Release = obj({ version: str(), notes: arr(str()) });
export type Release = Static<typeof Release>;

/** The newer version to tell of, for the Pi's owners. */
export const Updates = versionPlugin.remote("updates", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** `null`: none is newer than the one that runs, or the owner hid it. */
	state: { offer: union([nul(), Release]) },
	methods: {
		/** Tells of `version` no more; the next one shows again. */
		hide: method(obj({ version: str({ max: 40 }) })),
	},
});
