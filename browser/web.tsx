// The plugin on the page: the panel as a view of a chat's side area (in its "+" menu, and in Framelift's list of apps), and
// the agent tools' switches in Settings (Agent tools).
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { checkValue, defineFacet, type SessionId, Translations, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { CheckRow, plugin, useAction, useHeld, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SwitchLabel, switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { ConversationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type AttachReport,
	ComposerParts,
	SessionParts,
	type SidePartProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import styles from "./browser.module.css";
import { feedback } from "./feedback.ts";
import { BrowserIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { BROWSER_SWITCHES, Browser, BrowserToolsKind } from "./own.ts";
import { BrowserPane, Waiting } from "./pane.tsx";
import { browserPlugin } from "./plugin.ts";
import type { Annotation, Command, Reply } from "./protocol.ts";
import { Refused, refusedHint, Starting } from "./said.tsx";

/** The panel; its piece of the address is the conversation whose tabs it shows, none for the main one. */
const Pane = plugin(browserPlugin.name).sidePart<ConversationKey | undefined>("pane");
const labels = Object.fromEntries(
	BROWSER_SWITCHES.map((name) => [name, { label: messages.message("tool", name[0]?.toUpperCase() + name.slice(1)) }]),
) as Record<(typeof BROWSER_SWITCHES)[number], SwitchLabel>;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		{
			...sidePart({
				token: Pane,
				title: messages.message("title"),
				icon: BrowserIcon,
				component: BrowserView,
				// Another tab in front keeps what is open in the panel.
				keepMounted: true,
				route: {
					parse: ([value, ...inner]) => {
						if (value !== undefined && checkValue(ConversationKey, value) !== undefined) return undefined;
						return { value: value as ConversationKey | undefined, inner };
					},
					format: (value) => (value === undefined ? [] : [value]),
				},
			}),
			// One of the bundle's apps, after Tasks (Framelift's launcher reads this field; Pi ignores it).
			bundleApp: { order: 15 },
		},
	]);
	switchesPage(self, BrowserToolsKind, {
		makeRow: CheckRow,
		icon: BrowserIcon,
		switches: BROWSER_SWITCHES,
		labels,
		title: messages.message("tools"),
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
	});
});

function BrowserView({ session, conversation, route }: SidePartProps<ConversationKey | undefined>) {
	const active = route.value ?? conversation;
	return (
		<div className={styles.view}>
			<ConversationPicker onPick={route.go} session={session} value={active} />
			<div className={styles.room}>
				<Connected conversation={active} key={`${session}:${active}`} session={session} />
			</div>
		</div>
	);
}

const NONE = [] as const;

function Connected({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	const hold = useHeld(Browser, { session }, NONE);
	const browser = hold.kind === "ready" ? hold.held.plain : undefined;
	const { overlap } = useAction(browser);
	const { t } = useMessages(messages);
	const feed = useHeld(AgentConversation, { session, conversation }, NONE);
	const sender = feed.kind === "ready" ? feed.held : undefined;
	const submit = useAction(sender);
	// The composer's own way to add files: a comment's picture comes as any other picture does.
	const files = useRegistry(ComposerParts)?.get("pi.files.attach")?.value;
	const Attacher = files?.slot === "attach" ? files.component : undefined;
	const [upload, setUpload] = useState<AttachReport>({ kind: "loading" });
	const where = useMemo(() => ({ workspace: session, session, conversation }), [session, conversation]);
	if (browser === undefined)
		return hold.kind === "loading" ? (
			<Waiting shown="starting">
				<Starting />
			</Waiting>
		) : (
			<Waiting shown="refused">
				<Refused why="access" />
			</Waiting>
		);
	async function run(command: Command): Promise<Reply> {
		const result = await overlap((ctx) => browser!.run({ conversation, command }, ctx));
		if (result.kind === "failed") throw new Error(result.error);
		return JSON.parse(result.value);
	}
	/** Whether the chat is still the owner's alone: it may be shared since the picture was taken. */
	async function check() {
		const { refused } = await run({ action: "state" });
		if (refused) throw new Error(t(refusedHint(refused)));
	}
	async function send(annotations: Annotation[], message: string) {
		const channel = sender?.can.send;
		if (!channel) throw new Error(t("noWriting"));
		if (upload.kind === "none") throw new Error(upload.why);
		if (!Attacher || upload.kind !== "attach") throw new Error(t("noPictures"));
		await check();
		const parts = await feedback(annotations, message, upload.attach);
		await check();
		const result = await submit.run((ctx) => channel.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx));
		if (result.kind !== "done") throw new Error(result.kind === "failed" ? result.error : t("oneAtATime"));
	}
	return (
		<>
			{Attacher ? <Attacher report={setUpload} where={where} /> : null}
			<BrowserPane chat={`${session}:${conversation}`} run={run} send={send} />
		</>
	);
}
