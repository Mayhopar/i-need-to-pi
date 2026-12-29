// The texts Pi itself shows for the plugin, and the refusals a person reads. The page's own words are in its components.

import { talkPlugin } from "./plugin.ts";

export const messages = talkPlugin.messages({
	en: {
		conversation: "Conversation",
		tickOpen: "Open",
		notOwner: "Only an owner of this Pi can add contacts.",
		notYours: "This conversation is not yours.",
		known: "This person is a contact already.",
		yourself: "You can't add yourself.",
		joined: "They have joined already.",
		notIn: "This device is not one of yours yet.",
		tooMany:
			"You use Talk on 50 browsers. End a sign-in you no longer need under Your settings → Sign-ins and security.",
		notKey: "This browser's key is not one Talk can use.",
		noSend: "You can't write in that chat.",
		full: "This Pi keeps no more contacts.",
		tooLarge: "The picture is larger than 10 MB.",
		gone: "The picture is not there any more.",
	},
});
