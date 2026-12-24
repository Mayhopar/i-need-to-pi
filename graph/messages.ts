// The texts Pi shows for the plugin outside its own views: the app's name in the app switcher, the pane's in a
// session's "+" menu, and its commands' in the command menu and the keys editor.

import { graphPlugin } from "./plugin.ts";

export const messages = graphPlugin.messages({
	en: {
		title: "Agent Graph",
		zoomIn: "Agent Graph: Zoom in",
		zoomOut: "Agent Graph: Zoom out",
		fit: "Agent Graph: Fit to view",
		jump: "Agent Graph: Jump to running work",
		toggle: "Agent Graph: Open or close",
	},
});
