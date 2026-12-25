import { defineFacet } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Mount } from "./panel.tsx";

export default defineFacet((_host, self) => {
	// A part of the composer's footer that draws nothing there: the way into a session's area, from where the panel
	// finds the chat's pane and draws itself in its margin.
	composerPart(self, { slot: "footer", part: "local.pipeline.panel", component: Mount });
});
