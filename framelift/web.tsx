import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, plugin, UndoIcon } from "@earendil-works/pi-roam/v1/web";
import type * as Coding from "@earendil-works/pi-roam/v1/web/coding";
import { RowArchive } from "./archive.tsx";
import { arrangedList, mounted, RowDrag } from "./drag.tsx";
import "./frame.css";
import { Icons } from "./icons.tsx";
import { messages } from "./messages.ts";

// Named here instead of imported from Coding's contract: Pi Roam 1.10.0 refuses to build a contract import when it was
// started through a path spelled in another case than the folder's.
const coding = plugin("pi.coding");
const CodingRailSections: typeof Coding.CodingRailSections = coding.registry("rail-sections", { version: 1 });
const CodingRailActions: typeof Coding.CodingRailActions = coding.registry("rail-actions", { version: 1 });

export default defineFacet((_host, self) => {
	pageHold(self, Icons);
	// Sections for the rail's model and its life alone: they draw nothing of their own, so they take no room. A refused
	// drop says why at the list's top.
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "local.frame.drag", order: 1, component: RowDrag },
		{ slot: "body", part: "local.frame.archive", order: 1000, component: RowArchive },
	]);
	self.contribute(CodingRailActions, [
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
