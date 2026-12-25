// The plugin on the page: the board as a view of a session's side area, beside the chat (in its "+" menu, and in
// Framelift's list of apps), and the agent tools' switches in Settings (Agent tools). The board has no row in the
// rail and no screen of its own: it is opened beside a chat, nowhere else.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BoardPane } from "./board.tsx";
import { messages } from "./messages.ts";
import { TASKS_SWITCHES, TasksToolsKind } from "./own.ts";
import { TasksPane } from "./own.web.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: TasksPane,
				title: messages.message("app"),
				icon: TaskAltIcon,
				component: BoardPane,
			}),
			// One of the bundle's apps (Framelift's launcher lists those first and reads this field; Pi ignores it), the
			// first. No full-screen form: the board lives beside a chat.
			bundleApp: { order: 10 },
		},
	]);
	switchesPage(self, TasksToolsKind, {
		makeRow: CheckRow,
		title: messages.message("app"),
		icon: TaskAltIcon,
		switches: TASKS_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			list: { label: messages.message("toolList") },
			add: { label: messages.message("toolAdd") },
			move: { label: messages.message("toolMove") },
			update: { label: messages.message("toolUpdate") },
			remove: { label: messages.message("toolRemove") },
		},
	});
});
