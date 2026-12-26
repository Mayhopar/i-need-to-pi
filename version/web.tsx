import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { NewVersion } from "./card.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	// A section for the rail's life alone: it draws above the rail's foot (card.tsx).
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "local.version.card", order: 1003, component: NewVersion },
	]);
	self.contribute(Translations, messages.translations);
});
