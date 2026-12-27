// The plugin on the page: the panel as a view of a chat's side area (in its "+" menu, and in Framelift's list of apps), and
// the agent tool's switch in Settings (Agent tools).

import { checkValue, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, plugin } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { PlainIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { nameOf } from "./names.ts";
import { DesignFile, PLAIN_SWITCHES, PlainToolsKind } from "./own.ts";
import { PlainPane } from "./pane.tsx";

/** The panel; its piece of the address is the open design's file, none for the list. */
const Pane = plugin("local.plain").sidePart<string | undefined>("pane");

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: Pane,
				title: messages.message("app"),
				icon: PlainIcon,
				component: PlainPane,
				// Another tab in front keeps the canvas with its undo history.
				keepMounted: true,
				tabTitle: (file) => (file === undefined ? undefined : `Plain · ${nameOf(file)}`),
				route: {
					parse: ([file, ...inner]) =>
						file === undefined || checkValue(DesignFile, file) === undefined ? { value: file, inner } : undefined,
					format: (file) => (file === undefined ? [] : [file]),
				},
			}),
			// One of the bundle's apps, after Tasks and Agent Graph (Framelift's launcher reads this field; Pi ignores it).
			bundleApp: { order: 25 },
		},
	]);
	switchesPage(self, PlainToolsKind, {
		makeRow: CheckRow,
		title: messages.message("app"),
		icon: PlainIcon,
		switches: PLAIN_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { check: { label: messages.message("toolCheck") } },
	});
});
