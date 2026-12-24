// The plugin on the page: the board as a view of a session's side area (in its "+" menu, and where the rail's Tasks
// row opens it while a session shows: door.tsx), as the main view of its thing (the same row with no session
// showing), and the agent tools' switches in Settings (Agent tools).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TaskAltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BoardPane, BoardScreen } from "./board.tsx";
import { RailDoor } from "./door.tsx";
import { messages } from "./messages.ts";
import { TASKS_SWITCHES, TasksKind, TasksToolsKind, TasksView } from "./own.ts";
import { TasksPane } from "./own.web.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, TasksKind, {
		title: messages.message("app"),
		icon: TaskAltIcon,
		views: [{ id: TasksView, title: messages.message("view"), area: "main", component: BoardScreen, read: [] }],
	});
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: TasksPane,
				title: messages.message("app"),
				icon: TaskAltIcon,
				component: BoardPane,
				commands: RailDoor,
			}),
			// One of the bundle's apps (Framelift's launcher lists those first and reads this field; Pi ignores it), the
			// first. No full-screen form to open from a page with no session: the rail's row is the way there.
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
