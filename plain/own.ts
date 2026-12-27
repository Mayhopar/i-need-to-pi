// What the plugin's facets share.

import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { plainPlugin } from "./plugin.ts";

/** The agents' tools, one switch each. */
export const PLAIN_SWITCHES = ["check"] as const;

/** The agent tools kind: one seeded in Pi, so every session's agents get the tool unless a place switches it off. */
export const PlainToolsKind = plainPlugin.thing("tools", toolSwitches(PLAIN_SWITCHES, "Plain"));
