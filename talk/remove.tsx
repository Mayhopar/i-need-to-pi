// Removing a contact: the conversation goes for both, and, ticked, their role in the agent chats shared with them.

import { Checkbox } from "@earendil-works/elanor-react";
import { type PersonId, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ConfirmSheet, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { usePersonRoles } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import type { Held } from "./hold.tsx";
import type { Contact } from "./own.ts";

import styles from "./talk.module.css";

const LIST = new Intl.ListFormat("en");

type Props = { readonly contact: Contact; readonly talk: Held; readonly onClose: () => void };

export function Remove(props: Props) {
	const { person } = props.contact;
	return person === undefined ? <Question {...props} chats={[]} /> : <WithChats {...props} person={person} />;
}

function WithChats({ person, ...props }: Props & { readonly person: PersonId }) {
	const roles = usePersonRoles(person);
	const places = useRolePlaces(PI_WORKSPACE, {});
	if (roles.kind === "loading" || places.kind === "loading") return null;
	// Which chats they are in can't be told: the conversation can go all the same.
	if (roles.kind !== "ready" || places.kind !== "ready") return <Question {...props} chats={[]} />;
	const sessions = new Set(
		places.rows.filter(({ kind }) => kind === SessionWorkspace.name).map(({ workspace }) => workspace),
	);
	const chats = roles.rows
		.filter(({ thing, workspace, role }) => thing === null && role !== "none" && sessions.has(workspace))
		.map(({ workspace, place }) => ({ workspace, name: place }));
	return <Question {...props} chats={chats} />;
}

function Question({
	contact: { thing, name, person },
	talk,
	onClose,
	chats,
}: Props & { readonly chats: readonly { readonly workspace: WorkspaceId; readonly name: string }[] }) {
	const [also, setAlso] = useState(true);
	return (
		<ConfirmSheet
			act="Remove"
			data={{ "data-talk-remove-sheet": thing }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				const taken = also ? chats.map(({ workspace }) => workspace) : [];
				await talk.plain.remove({ thing, chats: taken }, ctx);
			}}
			text={
				person === undefined
					? "The invite link stops working."
					: "Your conversation is deleted for both of you, and can't be brought back."
			}
			title={`Remove ${name}?`}
		>
			{chats.length === 0 ? null : (
				// biome-ignore lint/a11y/noLabelWithoutControl: the checkbox in it is the control
				<label className={styles.check}>
					<Checkbox.Root checked={also} data-talk-also="" onCheckedChange={(on) => setAlso(on === true)}>
						<Checkbox.Indicator />
					</Checkbox.Root>
					<span>Also take them out of {LIST.format(chats.map((chat) => chat.name))}</span>
				</label>
			)}
		</ConfirmSheet>
	);
}
