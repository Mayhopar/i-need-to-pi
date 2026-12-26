import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { VersionLine } from "./line.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	// A section for the rail's life alone: it draws above the rail's foot (line.tsx).
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "local.version.line", order: 1003, component: VersionLine },
	]);
	self.contribute(Translations, messages.translations);
});
