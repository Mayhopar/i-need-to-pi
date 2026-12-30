// The plugin's texts for people.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { browserPlugin } from "./plugin.ts";

export const messages = browserPlugin.messages({
	en: {
		title: "Browser",
		tools: "Browser tools",
		note: "Agents can open pages and use them. A project’s chats share its sign-ins. While you are in control, agents wait.",
		hidden: "Disabled here: agents here and below can’t use the browser.",
		denied: "Browser works only in a chat that is yours alone, in a folder on this computer.",
		error: (reason: string) => reason,
		tool: (label: string) => label,
		missing: "Browser needs Chromium",
		missingHint: "A one-time download of about 200 MB. It’s separate from your own browser.",
		install: "Install",
		downloading: "Getting Chromium",
		downloadingHint: "You can keep chatting.",
		failed: "The download didn’t work",
		failedUnreachable: "There was no connection, or it broke off. Check your internet and try again.",
		failedChanged: "The file isn’t the expected one, so nothing was installed.",
		failedDisk: "There is no room on the disk, or no permission to write there.",
		failedBrowser: "Chromium couldn’t be downloaded. Check your internet and the room on your disk.",
		again: "Try again",
	},
});
