// The plugin's texts for people, but what plain itself says on its canvas.

import { plainPlugin } from "./plugin.ts";

export const messages = plainPlugin.messages({
	en: {
		app: "Plain",
		list: "Designs",
		newDesign: "New design",
		name: "Name",
		create: "Create",
		cancel: "Cancel",
		empty: "No designs yet",
		emptyHint: "Make one, or ask the agent to draw one. Designs are files in the designs folder, next to your code.",
		noFolder: "This chat works in no folder",
		noFolderHint: "Designs are files in a chat’s folder. Open a chat in a project.",
		linked: "The designs folder is a link to another folder. Plain only opens designs in the chat’s own folder.",
		noAccess: "You can’t open designs here",
		both: "Your agent changed this design too. Undo brings your last change back.",
		broken: (why: string) => `This file has a mistake: ${why}`,
		gone: "This design’s file is gone.",
		tooLarge: "This design is larger than 8 MB, and Plain can’t open it.",
		full: "This design is larger than 8 MB now, so your last changes aren’t saved. Use fewer or smaller pictures.",
		unsaved: "Your last changes aren’t saved yet. Trying again…",
		useThis: "Use this version",
		putBack: "Put it back",
		back: "All designs",
		canvas: "Design canvas",
		badName: 'A name can’t be empty, start with a dot, or have any of these: / \\ : * ? " < > |',
		nameTaken: "There is already a design with this name.",
		needsUse: "Ask the owner for Use access to this machine to open designs.",
		unreachable: "This machine can’t be reached.",
		toolsNote: "Agents write designs with their file tools. With this one they find out whether Plain can open them.",
		toolsHidden: "Disabled here: agents here and below can’t check designs.",
		toolCheck: "Check a design",
	},
});
