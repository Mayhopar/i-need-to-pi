import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { PLAIN_SWITCHES, PlainToolsKind } from "./own.ts";
import { plainPlugin } from "./plugin.ts";

/** The agent tools' switches, a value per tools thing. */
const PlainSwitches = plainPlugin.thingValue(PlainToolsKind, "switches", switchesValue(PLAIN_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, PlainToolsKind, PLAIN_SWITCHES, PlainSwitches);
});
