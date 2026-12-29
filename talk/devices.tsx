// What a browser shows that doesn't count among its person's devices, and what the others are asked about it.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import type { Held, OwnStanding } from "./hold.tsx";
import type { OwnDevice } from "./own.ts";
import styles from "./talk.module.css";

/** In place of the messages, and of Add contact, on a browser that can't have them; nothing while that isn't known. */
export function NotIn({ talk, own }: { readonly talk: Held; readonly own: OwnStanding }) {
	const action = useAction(talk.plain);
	const { id } = own;
	if (own.kind === "unsupported")
		return <Text>This browser can't keep the keys Talk needs. Update it, or leave its private window.</Text>;
	if (own.kind === "new") return <ComesIn talk={talk} />;
	if (own.kind !== "waits" || id === undefined) return null;
	// None left to ask: the person says so here.
	if (!talk.own.some(({ counts }) => counts))
		return (
			<Stack align="center" data-talk-waits="alone" gap="medium">
				<Text>
					This browser was opened with a link, not with your account. Any program on the Pi's machine can make one.
					None of your other devices is signed in, so nobody can allow it but you, here.
				</Text>
				<Button
					data-talk-use=""
					onClick={() => void action.run((ctx) => talk.plain.allow({ device: id }, ctx))}
					pending={action.pending}
				>
					Use this browser
				</Button>
				<ErrorLine text={action.error} />
			</Stack>
		);
	const isAsked = talk.own.some((device) => device.id === id && device.asked > 0);
	return (
		<Stack align="center" data-talk-waits={isAsked ? "asked" : ""} gap="medium">
			<Text>
				This browser was opened with a link, not with your account. Any program on the Pi's machine can make one, so
				it doesn't get your messages by itself. Sign in with Radius here, or allow it on a device you already use.
			</Text>
			{isAsked ? (
				<Text>Asked. Open Pi on a device you already use and press Allow.</Text>
			) : (
				<Button
					data-talk-ask=""
					onClick={() => void action.run((ctx) => talk.plain.ask({ device: id }, ctx))}
					pending={action.pending}
				>
					Ask my other devices
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Whether this browser counts shows once it came; refused, it says why. */
function ComesIn({ talk }: { readonly talk: Held }) {
	const action = useAction();
	const { run } = action;
	const { enter, me } = talk;
	useEffect(() => {
		void run(() => enter(me.person));
	}, [run, enter, me.person]);
	return <ErrorLine text={action.error} />;
}

/** In the sidebar of a device that counts: another of the person's asks. */
export function OwnAsk({ device: { id, name }, talk }: { readonly device: OwnDevice; readonly talk: Held }) {
	const action = useAction(talk.plain);
	return (
		<div className={styles.ask} data-talk-own-ask={id}>
			<span>{name} was opened with a link and wants to read your messages.</span>
			<div className={styles.buttons}>
				<Button
					data-talk-allow=""
					density="compact"
					onClick={() => void action.run((ctx) => talk.plain.allow({ device: id }, ctx))}
					pending={action.pending}
				>
					Allow
				</Button>
				<Button
					data-talk-refuse=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => talk.plain.refuse({ device: id }, ctx))}
				>
					Not me
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
