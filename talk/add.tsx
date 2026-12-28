// Adding a contact: someone who is on this Pi already, or someone new, by a link. Before the first one, this device and
// its recovery code (devices.tsx).

import { Button, CopyButton, Field, Form, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useAllPeople } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { Begin, NotLetIn } from "./devices.tsx";
import type { Held, OwnStanding } from "./hold.tsx";
import { noteAdded } from "./line.ts";
import styles from "./talk.module.css";
import { vaultOf } from "./vault.ts";

export function AddContact({ talk, own, onDone }: { talk: Held; own: OwnStanding; onDone: () => void }) {
	// Its code is shown once: the step stays until it is saved, though the device counts by then.
	const [beginning, setBeginning] = useState(own.kind === "none");
	if (beginning) return <Begin onDone={() => setBeginning(false)} talk={talk} />;
	if (own.kind === "loading") return null;
	if (own.kind !== "in") return <NotLetIn own={own} talk={talk} />;
	return <Who onDone={onDone} talk={talk} />;
}

function Who({ talk, onDone }: { readonly talk: Held; readonly onDone: () => void }) {
	const people = useAllPeople();
	const action = useAction(talk.plain);
	const [name, setName] = useState("");
	const [made, setMade] = useState<{ readonly name: string; readonly url: string }>();
	if (made !== undefined) return <InviteLink name={made.name} onDone={onDone} url={made.url} />;
	const known = new Set([talk.me.person, ...talk.rows.flatMap(({ person }) => person ?? [])]);
	const there = people.kind === "ready" ? people.rows.filter(({ person }) => !known.has(person)) : [];
	const add = async (args: Parameters<Held["plain"]["add"]>[0], ctx: Context) => {
		const added = await talk.plain.add(args, ctx);
		await noteAdded(vaultOf(talk.me.person), added.thing);
		return added;
	};
	const invite = async () => {
		const given = name.trim();
		if (given === "") return;
		const added = await action.run((ctx) => add({ invite: given }, ctx));
		if (added.kind === "done") setMade({ name: given, url: added.value.url! });
	};
	return (
		<Stack align="stretch" gap="medium">
			{there.length === 0 ? null : (
				<Stack align="stretch" gap="xSmall">
					<Text className={styles.quiet}>On this Pi</Text>
					<div>
						{there.map((each) => (
							<div className={styles.device} data-talk-person={each.person} key={each.person}>
								<Text>{each.name}</Text>
								<Button
									density="compact"
									hierarchy="secondary"
									onClick={async () => {
										const added = await action.run((ctx) => add({ person: each.person }, ctx));
										if (added.kind === "done") onDone();
									}}
								>
									Add
								</Button>
							</div>
						))}
					</div>
				</Stack>
			)}
			<Form aria-label="Invite someone new" onFormSubmit={() => void invite()}>
				<Stack align="stretch" gap="small">
					<Field.Root>
						<Field.Label>Invite someone new</Field.Label>
						<Input
							autoComplete="off"
							data-talk-name=""
							maxLength={100}
							onValueChange={setName}
							placeholder="Their name"
							value={name}
						/>
					</Field.Root>
					<Text className={styles.quiet}>
						You get a link to send them. It opens your conversation and nothing else on this Pi. They should sign
						in with Radius: that is how Pi knows them again on another device.
					</Text>
					<ErrorLine text={action.error} />
					<div className={styles.actions}>
						<Button data-talk-invite="" disabled={name.trim() === ""} pending={action.pending} type="submit">
							Make the link
						</Button>
					</div>
				</Stack>
			</Form>
		</Stack>
	);
}

/** An invite's link, to send. */
export function InviteLink({ name, url, onDone }: { readonly name: string; readonly url: string; onDone: () => void }) {
	// Without a public address the link is the Pi's own path.
	const whole = new URL(url, location.origin).href;
	return (
		<Stack align="stretch" gap="medium">
			<Text>Send this link to {name}. It works once, for seven days.</Text>
			<div className={styles.link} data-talk-link={whole}>
				{whole}
			</div>
			<div className={styles.actions}>
				<CopyButton hierarchy="secondary" value={whole}>
					Copy link
				</CopyButton>
				<Button data-talk-done="" onClick={onDone}>
					Done
				</Button>
			</div>
		</Stack>
	);
}
