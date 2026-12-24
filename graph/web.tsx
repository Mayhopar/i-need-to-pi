import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { GraphAppView } from "./app.tsx";
import { BarButton } from "./bar.tsx";
import { GRAPH_COMMANDS } from "./commands.ts";
import { GraphIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { GraphApp, GraphPane } from "./own.web.ts";
import { GraphPaneView } from "./pane.tsx";
import { GraphPaneDoor } from "./side.tsx";

export default defineFacet((_host, self) => {
	// Every recent session's graph. Not in the app switcher's list: its door is the title bar's button, on every page.
	appView(self, {
		id: GraphApp,
		title: messages.message("title"),
		icon: GraphIcon,
		component: GraphAppView,
		listed: false,
	});
	pageHold(self, BarButton);
	// In a session's "+" menu in Coding: that session's graph, beside its chat.
	self.contribute(SessionParts, [
		sidePart({
			token: GraphPane,
			title: messages.message("title"),
			icon: GraphIcon,
			component: GraphPaneView,
			// In every session's frame, also with the pane closed: the title bar's button opens the pane through it.
			commands: GraphPaneDoor,
		}),
	]);
	for (const each of GRAPH_COMMANDS) command(self, each);
	self.contribute(Translations, messages.translations);
});
