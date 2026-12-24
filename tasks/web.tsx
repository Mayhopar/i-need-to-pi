// The plugin on the page: the board as the main view of its thing (the row "Tasks" under Global in Coding's rail), and
// the agent tools' switches in Settings (Agent tools).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TaskAltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { BoardScreen } from "./board.tsx";
import { messages } from "./messages.ts";
import { TASKS_SWITCHES, TasksKind, TasksToolsKind, TasksView } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, TasksKind, {
		title: messages.message("app"),
		icon: TaskAltIcon,
		views: [{ id: TasksView, title: messages.message("view"), area: "main", component: BoardScreen, read: [] }],
	});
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
