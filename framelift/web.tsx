import {
	contribute,
	defineFacet,
	type FacetHost,
	type PiRoamPrincipal,
	Translations,
	until,
} from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold, plugin, UndoIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import type * as Coding from "@earendil-works/pi-roam/v1/web/coding";
import { RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import { PaneLayout } from "@earendil-works/pi-roam/v1/web/layout";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
import { FootAccount } from "./account.tsx";
import { AppsIcon } from "./apps-icons.tsx";
import { RowArchive } from "./archive.tsx";
import { AppsPane, AreaLink } from "./area.tsx";
import { AppsBar, Bar, RailToggle } from "./bar.tsx";
import { arrangedList, mounted, RowDrag } from "./drag.tsx";
import "./frame.css";
import { Icons } from "./icons.tsx";
import { Launcher, LauncherDoor } from "./launcher.tsx";
import { withMerge } from "./merge.tsx";
import { messages } from "./messages.ts";
import { framePlugin } from "./plugin.ts";
import { MarksLink, markActions, withLeftUnread } from "./unread.tsx";

// Named here instead of imported from Coding's contract: Pi Roam 1.10.0 refuses to build a contract import when it was
// started through a path spelled in another case than the folder's.
const coding = plugin("pi.coding");
const CodingRailSections: typeof Coding.CodingRailSections = coding.registry("rail-sections", { version: 1 });
const CodingRailActions: typeof Coding.CodingRailActions = coding.registry("rail-actions", { version: 1 });

/**
 * The frame's own parts drawn from inside the sidebar: its toggle (in the title bar), the account (at its foot) and the
 * marks its menus set.
 */
function RailChrome() {
	return (
		<>
			<RailToggle />
			<FootAccount />
			<MarksLink />
		</>
	);
}

/** Draws component `token` through `around`, which gets the page's own, read before ours takes its place. */
function standIn<Props>(
	host: FacetHost<PiRoamPrincipal>,
	name: string,
	token: ComponentToken<Props>,
	around: (BuiltIn: ComponentType<Props>) => ComponentType<Props>,
): void {
	contribute(host, framePlugin.id(name), (self) => {
		const replacing = self.writable<readonly ComponentEntry[]>([]);
		self.contribute(Components, replacing);
		const components = self.registry(Components);
		self.onLive(async (ctx) => {
			const all = await until(components, (value) => value.has(token.name), ctx);
			const BuiltIn = all.get(token.name)?.value.component as ComponentType<Props> | undefined;
			if (BuiltIn !== undefined) replacing.set([componentOf(token, around(BuiltIn), { replaces: true })]);
		});
	});
}

export default defineFacet((host, self) => {
	// Pi's pane layout and its sidebar's rows, drawn by ours.
	standIn(host, "panes", PaneLayout, withMerge);
	standIn(host, "rows", RailRowView, withLeftUnread);
	pageHold(self, Icons);
	// The title bar: the sidebar's toggle at its start, the pinned apps and the right panel's toggle at its end.
	self.contribute(Components, [componentOf(TitleBarView, Bar, { replaces: true })]);
	pageHold(self, AppsBar);
	// The launcher, a view of every session's side area (in its "+" menu too); its commands part and the composer's
	// footer part tell the bar of the area they are drawn in. Neither draws anything.
	self.contribute(SessionParts, [
		sidePart({
			token: AppsPane,
			title: messages.message("apps"),
			icon: AppsIcon,
			component: Launcher,
			commands: LauncherDoor,
		}),
	]);
	composerPart(self, { slot: "footer", part: "local.frame.area", component: AreaLink });
	// Sections for the rail's model and its life alone: they draw nothing of their own, so they take no room. A refused
	// drop says why at the list's top.
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "local.frame.drag", order: 1, component: RowDrag },
		{ slot: "body", part: "local.frame.archive", order: 1000, component: RowArchive },
		{ slot: "body", part: "local.frame.chrome", order: 1002, component: RailChrome },
	]);
	self.contribute(CodingRailActions, [
		...markActions,
		{
			id: "local.frame.reset-order",
			title: messages.message("resetOrder"),
			order: 70,
			icon: UndoIcon,
			appliesTo: (row) => arrangedList(row) !== undefined,
			run: async (row) => {
				const list = arrangedList(row);
				if (list !== undefined) mounted.reset(list);
			},
		},
	]);
	self.contribute(Translations, messages.translations);
});
