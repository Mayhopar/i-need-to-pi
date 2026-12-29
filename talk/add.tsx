// Adding a contact: someone who is on this Pi already, or someone new, by a link.

import { Button, CopyButton, Field, Form, Input, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, isLoopback } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useAllPeople } from "@earendil-works/pi-roam/v1/web/kit";
import { PublicAddressPartsAt } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useState } from "react";
import { NotIn } from "./devices.tsx";
import type { Held, OwnStanding } from "./hold.tsx";
import styles from "./talk.module.css";

export function AddContact({ talk, own, onDone }: { talk: Held; own: OwnStanding; onDone: () => void }) {
	const { enter, me } = talk;
	// The person has devices, and this browser is none of them yet: whether it may count shows once it came.
	const comes = own.kind === "new" && talk.own.some(({ counts }) => counts);
	const action = useAction();
	const { run } = action;
	useEffect(() => {
		if (comes) void run(() => enter(me.person));
	}, [comes, run, enter, me.person]);
	if (comes) return <ErrorLine text={action.error} />;
	if (own.kind !== "in" && own.kind !== "new") return <NotIn own={own} talk={talk} />;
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
		await talk.enter(talk.me.person);
		return talk.plain.add(args, ctx);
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
export function InviteLink({ name, url, onDone }: { name: string; url: string; onDone?: (() => void) | undefined }) {
	// Without a public address the link is the Pi's own path: good on this device alone, when that is where it is open.
	const address = new URL(url, location.origin);
	const local = !URL.canParse(url) && isLoopback(address);
	const whole = address.href;
	return (
		<Stack align="stretch" gap="medium">
			<Text>Send this link to {name}. It works once, for seven days.</Text>
			<div className={styles.link} data-talk-link={whole}>
				{whole}
			</div>
			{local ? (
				<>
					<Text data-talk-local="">
						This link works only on this device: your Pi has no address others can open. Give it one first, then
						make the link again.
					</Text>
					<PublicAddressPartsAt slot="invite" />
				</>
			) : null}
			<div className={styles.actions}>
				<CopyButton hierarchy="secondary" value={whole}>
					Copy link
				</CopyButton>
				{onDone === undefined ? null : (
					<Button data-talk-done="" onClick={onDone}>
						Done
					</Button>
				)}
			</div>
		</Stack>
	);
}
