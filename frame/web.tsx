import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold, plugin } from "@earendil-works/pi-roam/v1/web";
import type * as Coding from "@earendil-works/pi-roam/v1/web/coding";
import { RowArchive } from "./archive.tsx";
import "./frame.css";
import { Icons } from "./icons.tsx";

// Named here instead of imported from Coding's contract: Pi Roam 1.10.0 refuses to build a contract import when it was
// started through a path spelled in another case than the folder's.
const CodingRailSections: typeof Coding.CodingRailSections = plugin("pi.coding").registry("rail-sections", {
	version: 1,
});

export default defineFacet((_host, self) => {
	pageHold(self, Icons);
	// A section for the rail's model alone: it draws nothing of its own, so it takes no room.
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "local.frame.archive", order: 1000, component: RowArchive },
	]);
});
