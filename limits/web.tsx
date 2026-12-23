import { defineFacet } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type * as Coding from "@earendil-works/pi-roam/v1/web/coding";
import { Rings } from "./rings.tsx";

// Named here instead of imported from Coding's contract: Pi Roam 1.10.0 refuses to build a contract import when it was
// started through a path spelled in another case than the folder's.
const CodingRailSections: typeof Coding.CodingRailSections = plugin("pi.coding").registry("rail-sections", {
	version: 1,
});

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [{ slot: "body", part: "local.limits.rings", order: 1001, component: Rings }]);
});
