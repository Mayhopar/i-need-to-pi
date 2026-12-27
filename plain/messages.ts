// The plugin's texts for people, but what plain itself says on its canvas.

import { plainPlugin } from "./plugin.ts";

export const messages = plainPlugin.messages({
	en: {
		app: "Plain",
		badName: 'A name can’t be empty, start with a dot, or have any of these: / \\ : * ? " < > |',
		nameTaken: "There is already a design with this name.",
		needsUse: "Ask the owner for Use access to this machine to open designs.",
		unreachable: "This machine can’t be reached.",
		toolsNote: "Agents write designs with their file tools. With this one they find out whether Plain can open them.",
		toolsHidden: "Disabled here: agents here and below can’t check designs.",
		toolCheck: "Check a design",
	},
});
