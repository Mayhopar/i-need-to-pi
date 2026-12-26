import { versionPlugin } from "./plugin.ts";

export const messages = versionPlugin.messages({
	en: {
		running: (version: string) => `I need to Pi ${version}`,
		discuss: "Discuss",
		newVersion: (version: string) => `I need to Pi ${version} is out`,
		update: "Update",
		updating: "Updating…",
		download: "Download",
		allChanges: "All changes",
		hide: "Hide until the next version",
		nothingNewer: "Pi found nothing newer to install. If an update is waiting, press Apply on the Plugins page.",
	},
});
