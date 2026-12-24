// The graph view's commands, each with its default keys, which a person may change in Pi's keys editor. Declared
// here, registered by the web facet and handled by a graph view while one shows, so the keys go through Pi's own
// dispatch (its two-step keys and a focused field come first) and do nothing on any other screen.

import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { graphPlugin } from "./plugin.ts";

/** Zooms in about the view's centre. */
export const ZoomInCommand: Command = {
	id: graphPlugin.id("zoom-in"),
	title: messages.message("zoomIn"),
	keys: ["=", "shift+="],
	repeats: true,
};

/** Zooms out about the view's centre. */
export const ZoomOutCommand: Command = {
	id: graphPlugin.id("zoom-out"),
	title: messages.message("zoomOut"),
	keys: ["-"],
	repeats: true,
};

/** Fits the graph to the view. */
export const FitCommand: Command = { id: graphPlugin.id("fit"), title: messages.message("fit"), keys: ["0"] };

/** Jumps to running work, again for the next. */
export const JumpCommand: Command = { id: graphPlugin.id("jump"), title: messages.message("jump"), keys: ["j"] };

/** Every command a graph view handles, for the web facet to register. */
export const GRAPH_COMMANDS: readonly Command[] = [ZoomInCommand, ZoomOutCommand, FitCommand, JumpCommand];
