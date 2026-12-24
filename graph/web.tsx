import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { GraphAppView } from "./app.tsx";
import { GraphDoor, leaveWhole, openWhole } from "./bar.tsx";
import { GRAPH_COMMANDS } from "./commands.ts";
import { GraphIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { GraphApp, GraphPane } from "./own.web.ts";
import { GraphPaneView } from "./pane.tsx";
import { GraphPaneDoor } from "./side.tsx";

export default defineFacet((_host, self) => {
	// Every recent session's graph. Not in the app switcher's list: its door is the pane's pin in the title bar, on
	// every page, and the command.
	appView(self, {
		id: GraphApp,
		title: messages.message("title"),
		icon: GraphIcon,
		component: GraphAppView,
		listed: false,
	});
	pageHold(self, GraphDoor);
	// In a session's "+" menu in Coding: that session's graph, beside its chat.
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: GraphPane,
				title: messages.message("title"),
				icon: GraphIcon,
				component: GraphPaneView,
				// In every session's frame, also with the pane closed: the command opens the pane through it.
				commands: GraphPaneDoor,
			}),
			// One of the bundle's apps (Framelift's launcher lists those first and reads this field; Pi ignores it), after
			// Tasks, with a full-screen form: the app above, which a pinned graph opens on a page with no session.
			bundleApp: { order: 20, whole: { app: GraphApp, open: openWhole, leave: leaveWhole } },
		},
	]);
	for (const each of GRAPH_COMMANDS) command(self, each);
	self.contribute(Translations, messages.translations);
});
