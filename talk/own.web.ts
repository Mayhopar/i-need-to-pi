// The plugin's names of the page alone.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** What is written and not sent, by conversation: for this page's life, since nothing of a conversation is kept readable. */
export const Draft = plugin("forktheseguys.talk").pageSlot<string>("draft", { initial: "" });

/** A conversation in the main area. */
export const ConversationViewId = plugin("forktheseguys.talk").view("conversation");
