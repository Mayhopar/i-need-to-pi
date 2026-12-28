// A message sent on to an agent chat: which chat, and the words, which the person may change. Only they go, as the
// person's own message.

import { Button, Dropdown, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useLinks, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { useChats } from "./chats.ts";
import type { Held } from "./hold.tsx";
import { PASS_MAX } from "./own.ts";
import styles from "./talk.module.css";
import { forPi } from "./words.ts";

export function SendToPi({ talk, from, said, onDone }: { talk: Held; from: string; said: string; onDone: () => void }) {
	const chats = useChats("send");
	const action = useAction(talk.plain);
	const popup = usePopup();
	const links = useLinks();
	const [text, setText] = useState(() => forPi(from, said));
	const [picked, setPicked] = useState<WorkspaceId>();
	const [sent, setSent] = useState<{ readonly chat: WorkspaceId; readonly name: string }>();
	const [requestId] = useState(() => crypto.randomUUID());
	if (chats === undefined) return null;
	if (chats.length === 0) return <Text>There is no agent chat you can write in yet.</Text>;
	if (sent !== undefined)
		return (
			<Stack align="stretch" gap="medium">
				<Text data-talk-sent="">Sent to “{sent.name}”.</Text>
				<div className={styles.actions}>
					<Button hierarchy="secondary" onClick={onDone}>
						Done
					</Button>
					<Button onClick={() => links.open({ kind: "workspace", workspace: sent.chat })}>Open the chat</Button>
				</div>
			</Stack>
		);
	const chat = chats.find(({ workspace }) => workspace === picked) ?? chats[0]!;
	const items = chats.map(({ workspace, name, place }) => ({
		value: workspace,
		label: place === undefined ? name : `${name} (${place})`,
	}));
	const send = async () => {
		const passed = await action.run((ctx) =>
			talk.plain.pass({ chat: chat.workspace, text: text.trim(), requestId }, ctx),
		);
		if (passed.kind === "done") setSent({ chat: chat.workspace, name: chat.name });
	};
	return (
		<Stack align="stretch" gap="medium">
			<Dropdown.Root<WorkspaceId>
				items={items}
				onOpenChange={popup.onOpenChange}
				onValueChange={(next) => {
					if (next !== null) setPicked(next);
				}}
				open={popup.open}
				value={chat.workspace}
			>
				<Dropdown.Trigger aria-label="Agent chat" data-talk-to="">
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup>
							<Dropdown.List>
								{items.map(({ value, label }) => (
									<Dropdown.Item key={value} value={value}>
										<Dropdown.ItemText>{label}</Dropdown.ItemText>
										<Dropdown.ItemIndicator />
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<Field.Root>
				<Field.Label>Your message to the agent</Field.Label>
				<TextArea data-talk-pass="" maxLength={PASS_MAX} onValueChange={setText} rows={8} value={text} />
			</Field.Root>
			<Text className={styles.quiet}>
				The agent, its model and everyone in that chat can read this. Nothing else of your conversation goes with
				it.
			</Text>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button
					data-talk-pass-send=""
					disabled={text.trim() === ""}
					onClick={() => void send()}
					pending={action.pending}
				>
					Send
				</Button>
			</div>
		</Stack>
	);
}
