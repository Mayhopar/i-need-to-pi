// The sidebar's Contacts, under the chats: a row per contact, the last talked to first, a dot for what is unread; + for
// an owner. A contact's things are done from the row's ⋯.

import { Button, Heading, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, Menu, SheetFrame, useAction, useHeld, usePopup, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import { AddContact, InviteLink } from "./add.tsx";
import { Digits, OwnAsk, OwnDevices, TheirDevices } from "./devices.tsx";
import { ContactDrop, dragContact } from "./drag.tsx";
import { type Held, ownActs, useOwnStanding, useTalk } from "./hold.tsx";
import { MoreIcon, PlusIcon } from "./icons.tsx";
import { type Contact, Contacts, ConversationKind, THING_NAME } from "./own.ts";
import { useUnsaved } from "./recovery.tsx";
import { Remove } from "./remove.tsx";
import { Initial, PickChat } from "./share.tsx";
import styles from "./talk.module.css";

export function ContactsSection({ model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const talk = useTalk();
	// Nothing for a guest with no contact, and nothing while it loads.
	if (talk === undefined || (talk.rows.length === 0 && !talk.me.owner)) return null;
	return <Section model={model} talk={talk} />;
}

function Section({ model, talk }: { readonly model: RailModel; readonly talk: Held }) {
	const own = useOwnStanding(talk);
	const unsaved = useUnsaved(talk.me.person);
	const renewing = useAction();
	const sheet = useSheet();
	const menu = usePopup();
	return (
		<div data-talk-contacts="">
			<div className={styles.head}>
				<Heading className={styles.title} level={3} size={6}>
					Contacts
				</Heading>
				{talk.me.owner ? (
					<Menu.Root popup={menu}>
						<Menu.Trigger
							render={
								<IconButton aria-label="Add a contact, your devices" data-talk-plus="" hierarchy="tertiary">
									<PlusIcon />
								</IconButton>
							}
						/>
						<Menu.Portal>
							<Menu.Positioner align="end">
								<Menu.Popup>
									<Menu.Item data-talk-add="" onClick={() => sheet.open("add")}>
										Add contact…
									</Menu.Item>
									<Menu.Item data-talk-own="" onClick={() => sheet.open("own")}>
										Your devices…
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				) : null}
			</div>
			{unsaved && own.kind === "in" && own.standing !== undefined ? (
				<div className={styles.ask} data-talk-unsaved="">
					<span>You closed your recovery code without saying you saved it.</span>
					<div className={styles.buttons}>
						<Button
							hierarchy="secondary"
							onClick={() => void renewing.run(() => ownActs(talk).renew(own.standing!))}
							pending={renewing.pending}
						>
							Make a new one
						</Button>
					</div>
					<ErrorLine text={renewing.error} />
				</div>
			) : null}
			{own.kind === "in"
				? own.standing?.waiting.map((device) => (
						<div className={styles.ask} data-talk-own-ask={device.id} key={device.id}>
							<span>
								You are on a new device: {device.name}. Allow it only if it shows{" "}
								<Digits>{own.numbers[device.id]}</Digits>.
							</span>
							<div className={styles.buttons}>
								<OwnAsk device={device} talk={talk} />
							</div>
						</div>
					))
				: null}
			<ul className={styles.list}>
				{talk.rows.map((contact) => (
					<ContactRow contact={contact} key={contact.thing} model={model} talk={talk} />
				))}
			</ul>
			<ContactDrop />
			{sheet.isOpen("add") ? (
				<SheetFrame onClose={sheet.close} title="Add contact">
					<AddContact onDone={sheet.close} own={own} talk={talk} />
				</SheetFrame>
			) : null}
			{sheet.isOpen("own") ? (
				<SheetFrame onClose={sheet.close} title="Your devices">
					<OwnDevices own={own} talk={talk} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The contact as the rail knows a thing's row: its address, and whether it is what the main area shows. */
const railRow = ({ thing, place }: Contact): RailRow => ({
	...{ kind: "thing", workspace: place, thing, thingKind: ConversationKind.name },
	...{ name: THING_NAME, from: null, letIn: true, shares: false, places: false, fixed: false, kept: false },
	...{ hidden: false, path: [place] },
});

function ContactRow({ contact, model, talk }: { contact: Contact; model: RailModel; talk: Held }) {
	const { thing, name, host, person, unread, waiting } = contact;
	const [row] = useState(() => railRow(contact));
	const selected = model.state.useSelected(row);
	const sheet = useSheet();
	const menu = usePopup();
	const [sharing, setSharing] = useState(false);
	const invited = person === undefined;
	const mark = unread || waiting > 0;
	return (
		<li className={styles.row} data-talk-contact={thing}>
			<Initial name={name} />
			<a
				aria-current={selected ? "page" : undefined}
				aria-description={invited ? "Invited" : mark ? "Unread" : undefined}
				className={styles.name}
				href={model.linkOf(row)}
				onDragStart={
					person === undefined ? undefined : (event) => dragContact(event, { person, name }, row.workspace)
				}
			>
				{name}
			</a>
			<div className={styles.end}>
				{mark ? <span className={`${styles.dot} ${styles.mark}`} data-talk-unread="" /> : null}
				{!mark && invited ? <span className={styles.mark}>Invited</span> : null}
				{host ? (
					<Menu.Root popup={menu}>
						<Menu.Trigger
							render={
								<IconButton
									aria-label={`More for ${name}`}
									className={styles.more}
									data-talk-more=""
									density="compact"
									hierarchy="tertiary"
								>
									<MoreIcon />
								</IconButton>
							}
						/>
						<Menu.Portal>
							<Menu.Positioner align="end">
								<Menu.Popup>
									{invited ? (
										<Menu.Item onClick={() => sheet.open("link")}>Invite link…</Menu.Item>
									) : (
										<>
											<Menu.Item data-talk-share-a-chat="" onClick={() => setSharing(true)}>
												Share a chat…
											</Menu.Item>
											<Menu.Item onClick={() => sheet.open("devices")}>Devices…</Menu.Item>
										</>
									)}
									<Menu.Separator />
									<Menu.Item data-talk-remove="" onClick={() => sheet.open("remove")}>
										Remove contact…
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				) : null}
			</div>
			{sheet.isOpen("link") ? (
				<SheetFrame onClose={sheet.close} title={`Invite ${name}`}>
					<LinkAgain name={name} onDone={sheet.close} thing={thing} />
				</SheetFrame>
			) : null}
			{sheet.isOpen("devices") ? (
				<SheetFrame onClose={sheet.close} title={`${name}'s devices`}>
					<TheirDevices me={talk.me.person} name={name} thing={thing} />
				</SheetFrame>
			) : null}
			{sharing && person !== undefined ? (
				<PickChat name={name} onClose={() => setSharing(false)} person={person} />
			) : null}
			{sheet.isOpen("remove") ? <Remove contact={contact} onClose={sheet.close} talk={talk} /> : null}
		</li>
	);
}

/** The link of a contact still invited: asked for as it is opened, since it may have run out. */
export function LinkAgain({ thing, name, onDone }: { thing: ThingId; name: string; onDone?: () => void }) {
	const hold = useHeld(Contacts, {}, []);
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(plain);
	const [url, setUrl] = useState<string>();
	if (url !== undefined) return <InviteLink name={name} onDone={onDone} url={url} />;
	return (
		<Stack align="stretch" gap="medium">
			<Text>{name} hasn't opened your link yet. Here it is again, or a new one if it ran out.</Text>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button
					data-talk-link-again=""
					disabled={plain === undefined}
					onClick={async () => {
						const again = await action.run((ctx) => plain!.link({ thing }, ctx));
						if (again.kind === "done") setUrl(again.value.url);
					}}
					pending={action.pending}
				>
					Show the link
				</Button>
			</div>
		</Stack>
	);
}
