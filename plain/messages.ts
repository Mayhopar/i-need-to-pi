// The plugin's texts for people, but what plain itself says on its canvas.

import { plainPlugin } from "./plugin.ts";

export const messages = plainPlugin.messages({
	en: {
		app: "Plain",
		toolsNote: "Agents write designs with their file tools. With this one they find out whether Plain can open them.",
		toolsHidden: "Disabled here: agents here and below can’t check designs.",
		toolCheck: "Check a design",
	},
});
