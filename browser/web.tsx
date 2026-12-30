// The plugin on the page: the panel as a view of a chat's side area (in its "+" menu, and in Framelift's list of apps), and
// the agent tools' switches in Settings (Agent tools).
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { checkValue, defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { CheckRow, plugin, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type SwitchLabel, switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { ConversationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./browser.module.css";
import { BrowserIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { BROWSER_SWITCHES, Browser, BrowserToolsKind } from "./own.ts";
import { BrowserPane, Waiting } from "./pane.tsx";
import { browserPlugin } from "./plugin.ts";
import type { Command, Reply } from "./protocol.ts";
import { Refused, Starting } from "./said.tsx";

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
	return <BrowserPane run={run} />;
}
