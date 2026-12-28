// Sharing an agent chat with a contact: the popup a drop opens (drag.tsx), the same from a contact's menu, where the chat
// is picked first, and from a link in a message. Nothing is shared before Share is pressed.

import { Button, Radio, Stack, Text } from "@earendil-works/elanor-react";
import { InviteAgents, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import {
	ErrorLine,
	NotAvailable,
	SheetFrame,
	useAction,
	useHeld,
	useNames,
	usePeople,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
import { useRef, useState } from "react";
import { type Chat, useChats } from "./chats.ts";
import styles from "./talk.module.css";

type Role = "viewer" | "participant" | "editor";
type Who = { readonly person: PersonId; readonly name: string };

/** The machine chat `chat`'s agent works on, by its name; none known yet: "this Pi's machine". */
function useMachine(chat: WorkspaceId, mayShare: boolean): string {
	const names = useNames();
	const agents = useHeld(InviteAgents, mayShare ? { workspace: chat, agentsOn: Machine.name } : undefined, ["agents"]);
	const things = useThings(chat);
	const working = agents.kind === "ready" ? agents.held.data.agents.rows.map(({ thing }) => thing) : [];
	const found = things.kind === "ready" ? things.rows.filter(({ thing }) => working.includes(thing)) : [];
	const called = found.map(({ kind, name }) => names.thing(kind, name));
	return called.length === 1 && called[0] !== "This device" ? called[0]! : "this Pi's machine";
}

/** The popup: `who` filled in, what they may do to choose. */
export function ShareChat({
	chat,
	onClose,
	...who
}: Who & { readonly chat: WorkspaceId; readonly onClose: () => void }) {
	const { sheet, open } = useDialog(onClose);
	const hold = useWorkspace(chat, ["info"]);
	if (!open) return null;
	const name = hold.kind === "ready" ? hold.held.data.info.name : "";
	return (
		<SheetFrame onClose={sheet.close} title={name === "" ? "Share chat" : `Share “${name}”`}>
			{hold.kind === "loading" ? null : hold.kind === "ready" && hold.held.can.share !== undefined ? (
				<Choose {...who} chat={chat} onDone={sheet.close} share={hold.held.can.share} />
			) : (
				<NotAvailable />
			)}
		</SheetFrame>
	);
}

type Share = NonNullable<Extract<ReturnType<typeof useWorkspace>, { kind: "ready" }>["held"]["can"]["share"]>;

function Choose({
	person,
	name,
	chat,
	share,
	onDone,
}: Who & { readonly chat: WorkspaceId; readonly share: Share; readonly onDone: () => void }) {
	const people = usePeople(chat);
	const machine = useMachine(chat, true);
	const action = useAction(share);
	const [picked, setPicked] = useState<Role>();
	if (people.kind === "loading") return null;
	if (people.kind !== "ready") return <NotAvailable />;
	const there = people.rows.find(({ party }) => party.kind === "person" && party.person === person);
	if (there?.role === "admin")
		return (
			<Stack align="stretch" gap="medium">
				<Text data-talk-share-admin="">{name} is an Admin of this chat already, and may do everything in it.</Text>
				<div className={styles.actions}>
					<Button onClick={onDone}>Done</Button>
				</div>
			</Stack>
		);
	const now = there?.role as Role | undefined;
	const role = picked ?? now ?? "participant";
	const choices: readonly (readonly [Role, string, string])[] = [
		["viewer", "Watch", "Reads the whole chat and the files in its folder, and sees its terminals"],
		["participant", "Take part", `Also writes to the agent, which works on ${machine}`],
		["editor", "Work on it", `Also types in terminals, and opens and changes any file on ${machine}`],
	];
	return (
		<Stack align="stretch" gap="medium">
			<div className={styles.who}>
				<Initial name={name} />
				<Text data-talk-share-who={person}>{name}</Text>
			</div>
			<Radio.Group
				aria-label={`What ${name} may do`}
				onValueChange={(value) => setPicked(value as Role)}
				value={role}
			>
				{choices.map(([value, title, about]) => (
					// biome-ignore lint/a11y/noLabelWithoutControl: the radio in it is the control
					<label className={styles.choice} data-talk-role={value} key={value}>
						<Radio.Root value={value}>
							<Radio.Indicator />
						</Radio.Root>
						<span>
							<span>{title}</span>
							<span className={styles.quiet}>{about}</span>
						</span>
					</label>
				))}
			</Radio.Group>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button hierarchy="tertiary" onClick={onDone}>
					Cancel
				</Button>
				<Button
					data-talk-share=""
					disabled={now === role}
					onClick={async () => {
						const party = { kind: "person", person } as const;
						const done = await action.run((ctx) => share.setRole({ party, role }, ctx));
						if (done.kind === "done") onDone();
					}}
					pending={action.pending}
				>
					{now === undefined ? "Share" : "Save"}
				</Button>
			</div>
		</Stack>
	);
}

/** A person's initial in a circle, as Framelift draws the account. */
export function Initial({ name }: { readonly name: string }) {
	return (
		<span aria-hidden="true" className={styles.initial}>
			{[...name.trim()][0]?.toUpperCase() ?? "?"}
		</span>
	);
}

/** Share a chat… of a contact's menu: which one, then the popup. */
export function PickChat({ onClose, ...who }: Who & { readonly onClose: () => void }) {
	const [chat, setChat] = useState<WorkspaceId>();
	if (chat !== undefined) return <ShareChat {...who} chat={chat} onClose={onClose} />;
	return <Which name={who.name} onClose={onClose} onPick={setChat} />;
}

function Which({ name, onPick, onClose }: { name: string; onPick: (chat: WorkspaceId) => void; onClose: () => void }) {
	const chats = useChats("share");
	const picked = useRef<WorkspaceId>(undefined);
	// The one sheet closed, the other opens in its place.
	const { sheet, open } = useDialog(() => (picked.current === undefined ? onClose() : onPick(picked.current)));
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={`Share a chat with ${name}`}>
			{chats?.length === 0 ? <Text>You have no chats you can share.</Text> : null}
			<ChatList
				chats={chats ?? []}
				onPick={(chat) => {
					picked.current = chat;
					sheet.close();
				}}
			/>
		</SheetFrame>
	);
}

export function ChatList({ chats, onPick }: { chats: readonly Chat[]; onPick: (chat: WorkspaceId) => void }) {
	return (
		<ul className={styles.list}>
			{chats.map(({ workspace, name, place }) => (
				<li key={workspace}>
					<button
						className={styles.pick}
						data-talk-chat={workspace}
						onClick={() => onPick(workspace)}
						type="button"
					>
						<span className={styles.name}>{name}</span>
						{place === undefined ? null : <span className={styles.quiet}>{place}</span>}
					</button>
				</li>
			))}
		</ul>
	);
}
