// The plugin's names on the page: its app's id and its side pane's token.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import { graphPlugin } from "./plugin.ts";

/** The app: every recent session's graph. */
export const GraphApp = graphPlugin.app("app");

/** The pane beside a session: that session's graph. */
export const GraphPane = plugin("local.graph").sidePart<undefined>("pane");
