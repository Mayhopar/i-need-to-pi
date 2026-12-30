// The plugin on the page: the calendar as a view of a chat's side area (in its "+" menu, and in Framelift's list of
// apps). It takes the place of the Automation plugin's section in the left sidebar (sidebar.css).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { CalendarTabName } from "./open.tsx";
import { CalendarPane } from "./pane.tsx";
import { type Open, route } from "./route.ts";
import "./sidebar.css";

/** The app; its piece of the address is what is open in it, none for the calendar. */
const Pane = plugin("local.calendar").sidePart<Open | undefined>("pane");

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: Pane,
				title: messages.message("app"),
				icon: CalendarMonthIcon,
				component: CalendarPane,
				tabName: CalendarTabName,
				route,
			}),
			// One of the bundle's apps, right after Tasks (Framelift's launcher reads this field; Pi ignores it).
			bundleApp: { order: 15 },
		},
	]);
});
