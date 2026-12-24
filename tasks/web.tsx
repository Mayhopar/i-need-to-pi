// The plugin on the page: the Tasks app among Pi's apps, and the agent tools' switches in Settings (Agent tools).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, CheckRow, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { BoardApp } from "./board.tsx";
import { messages } from "./messages.ts";
import { TASKS_SWITCHES, TasksApp, TasksToolsKind } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { id: TasksApp, title: messages.message("app"), icon: TaskAltIcon, component: BoardApp });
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
