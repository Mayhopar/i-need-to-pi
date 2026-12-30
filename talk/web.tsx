// The plugin on the page: the sidebar's Contacts, a conversation's view, and what the page does for Talk with nothing of
// it on screen (hold.tsx).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { ContactsSection } from "./contacts.tsx";
import { ConversationView } from "./conversation.tsx";
import { Keeper } from "./hold.tsx";
import { TalkIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { ConversationKind } from "./own.ts";
import { ConversationViewId } from "./own.web.ts";

/** In a conversation thing's own row among Global's things: the stylesheet hides a row that has it. */
function Door() {
	return <span data-talk-door="" />;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, ConversationKind, {
		title: messages.message("conversation"),
		icon: TalkIcon,
		views: [
			{ id: ConversationViewId, title: messages.message("conversation"), area: "main", component: ConversationView },
		],
	});
	self.contribute(CodingRailRows, [{ kind: ConversationKind.name, icon: Door }]);
	// Under the chats (50), above Archive (90); on Pi Roam 1.10 the archive is the chats' own end.
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "forktheseguys.talk.contacts", order: 70, component: ContactsSection },
	]);
	pageHold(self, Keeper);
});
