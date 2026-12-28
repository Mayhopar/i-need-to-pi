// The sheets about devices: the person's own (with the recovery code), a contact's, and what a browser shows that is
// not let in yet.

import { Button, Checkbox, CopyButton, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { ConfirmPopover, ErrorLine, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { Device } from "./devices.ts";
import { type Held, type OwnStanding, ownActs, useLine } from "./hold.tsx";
import { addCode } from "./line.ts";
import styles from "./talk.module.css";

const DAY = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

/** A device's line: its name, since when, and what can be done with it. */
function DeviceLine({ device, note, children }: { device: Device; note?: string; children?: ReactNode }) {
	return (
		<div className={styles.device} data-talk-device={device.id}>
			<div>
				<Text>{device.name}</Text>
				<div className={styles.quiet}>{note ?? `Since ${DAY.format(device.at)}`}</div>
			</div>
			<div className={styles.buttons}>{children}</div>
		</div>
	);
}

/** The number both sides of an ask show: the same only if they see the same devices. */
export function Digits({ children }: { readonly children: string | undefined }) {
	return (
		<strong className={styles.number} data-talk-number="">
			{children ?? "…"}
		</strong>
	);
}

/** Takes a device out, after a question. */
function TakeOut({ name, onConfirm }: { readonly name: string; readonly onConfirm: () => Promise<void> }) {
	return (
		<ConfirmPopover
			act="Remove"
			onConfirm={onConfirm}
			text="It gets nothing that is said from now on. What it has read it may still have."
			title={`Remove ${name}?`}
			trigger={
				<Button data-talk-take-out="" density="compact" hierarchy="tertiary" semantic="negative">
					Remove
				</Button>
			}
		/>
	);
}

/** The recovery code, shown once: saved, then on. */
export function RecoveryCode({ code, onSaved }: { readonly code: string; readonly onSaved: () => void }) {
	const [saved, setSaved] = useState(false);
	return (
		<Stack align="stretch" gap="medium">
			<Text>
				This is your recovery code. It is the way back to your conversations if you ever lose every device, and it
				is shown only now. Keep it where you keep passwords.
			</Text>
			<div className={styles.recovery} data-talk-code="">
				{code}
			</div>
			<div className={styles.actions}>
				<CopyButton hierarchy="secondary" value={code}>
					Copy
				</CopyButton>
			</div>
			{/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox in it is the control */}
			<label className={styles.check}>
				<Checkbox.Root checked={saved} data-talk-saved="" onCheckedChange={(on) => setSaved(on === true)}>
					<Checkbox.Indicator />
				</Checkbox.Root>
				<span>I have saved it</span>
			</label>
			<div className={styles.actions}>
				<Button data-talk-continue="" disabled={!saved} onClick={onSaved}>
					Continue
				</Button>
			</div>
		</Stack>
	);
}

/** The first thing before the first contact: this device and its recovery code. */
export function Begin({ talk, onDone }: { readonly talk: Held; readonly onDone: () => void }) {
	const [code, setCode] = useState<string>();
	const action = useAction();
	if (code !== undefined) return <RecoveryCode code={code} onSaved={onDone} />;
	const begin = async () => {
		const made = await action.run(() => ownActs(talk).begin(false));
		if (made.kind === "done") setCode(made.value);
	};
	return (
		<Stack align="stretch" gap="medium">
			<Text>
				What you and your contacts say is locked on your devices, so your agents, their models and Pi's backups
				can't read it. The key stays in this browser.
			</Text>
			<Text>First you get a recovery code, in case you ever lose all your devices.</Text>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button data-talk-begin="" onClick={() => void begin()} pending={action.pending}>
					Show my recovery code
				</Button>
			</div>
		</Stack>
	);
}

/** What the person sees on a browser of theirs that is not one of their devices yet. */
export function NotLetIn({ talk, own }: { readonly talk: Held; readonly own: OwnStanding }) {
	const [typed, setTyped] = useState("");
	const [wrong, setWrong] = useState(false);
	const [over, setOver] = useState<string>();
	const action = useAction();
	const acts = ownActs(talk);
	if (over !== undefined) return <RecoveryCode code={over} onSaved={() => setOver(undefined)} />;
	if (own.kind === "unsupported")
		return <Text>This browser can't keep the keys Talk needs. Update it, or leave its private window.</Text>;
	const enter = async () => {
		const known = await action.run(() => acts.code(typed));
		setWrong(known.kind === "done" && !known.value);
	};
	return (
		<Stack align="stretch" data-talk-not-in={own.kind} gap="medium">
			<Text>
				{own.kind === "changed"
					? "Your devices were started over from another browser. If that wasn't you, someone else can sign in to this Pi as you."
					: own.kind === "refused"
						? "This browser was removed from your devices. Your recovery code lets it in again."
						: "This browser is new. Open Pi on a device you already use, check that it shows this number, and press Allow there. Or type your recovery code."}
			</Text>
			{own.kind === "asks" && own.id !== undefined ? <Digits>{own.numbers[own.id]}</Digits> : null}
			<form
				onSubmit={(event) => {
					event.preventDefault();
					void enter();
				}}
			>
				<Stack align="stretch" gap="small">
					<Field.Root>
						<Field.Label>Recovery code</Field.Label>
						<Input
							autoComplete="off"
							data-talk-code-field=""
							onValueChange={(value) => {
								setTyped(value);
								setWrong(false);
							}}
							spellCheck={false}
							value={typed}
						/>
					</Field.Root>
					<ErrorLine text={wrong ? "That is not your recovery code." : action.error} />
					<div className={styles.actions}>
						<ConfirmPopover
							act="Start over"
							onConfirm={async () => setOver(await acts.begin(true))}
							text="Your old messages can't be read by you any more, on any device. Your contacts are told, and go on once they say so."
							title="Start over without your devices and the code?"
							trigger={
								<Button data-talk-start-over="" hierarchy="tertiary" semantic="negative">
									Start over…
								</Button>
							}
						/>
						<Button data-talk-code-enter="" disabled={typed.trim() === ""} pending={action.pending} type="submit">
							Let this browser in
						</Button>
					</div>
				</Stack>
			</form>
		</Stack>
	);
}

/** The person's own devices. */
export function OwnDevices({ talk, own }: { readonly talk: Held; readonly own: OwnStanding }) {
	const action = useAction();
	const [code, setCode] = useState<string>();
	const acts = ownActs(talk);
	if (code !== undefined) return <RecoveryCode code={code} onSaved={() => setCode(undefined)} />;
	if (own.kind === "loading" || own.standing === undefined) return null;
	if (own.kind === "none") return <Text>You have none yet: they begin with your first contact.</Text>;
	if (own.kind !== "in") return <NotLetIn own={own} talk={talk} />;
	const { standing } = own;
	const renew = async () => {
		const made = await action.run(async () => {
			const { keys, id } = await acts.self();
			const first = standing.first!.id;
			const next = await addCode({ wire: talk.wire, person: talk.me.person, keys, by: id, first });
			for (const old of standing.in) if (old.kind === "code") await acts.mark(old, "takeOut");
			return next;
		});
		if (made.kind === "done") setCode(made.value);
	};
	return (
		<Stack align="stretch" gap="medium">
			<div>
				{standing.waiting.map((device) => (
					<DeviceLine
						device={device}
						key={device.id}
						note={`Asks to be let in. Allow it only if it shows ${own.numbers[device.id] ?? "…"}`}
					>
						<OwnAsk device={device} talk={talk} />
					</DeviceLine>
				))}
				{standing.in
					.filter(({ kind }) => kind === "browser")
					.map((device) => (
						<DeviceLine
							device={device}
							key={device.id}
							{...(device.id === own.id ? { note: "This device" } : {})}
						>
							{device.id === own.id ? null : (
								<TakeOut name={device.name} onConfirm={() => acts.mark(device, "takeOut")} />
							)}
						</DeviceLine>
					))}
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button data-talk-renew="" hierarchy="secondary" onClick={() => void renew()} pending={action.pending}>
					New recovery code
				</Button>
			</div>
		</Stack>
	);
}

/** Allow and Not me, for a browser of the person's own that asks. */
export function OwnAsk({ device, talk }: { readonly device: Device; readonly talk: Held }) {
	const action = useAction(talk.plain);
	return (
		<>
			<Button
				data-talk-allow=""
				density="compact"
				onClick={() => void action.run(() => ownActs(talk).mark(device, "let"))}
				pending={action.pending}
			>
				Allow
			</Button>
			<Button
				data-talk-refuse=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => void action.run((ctx) => talk.plain.refuse({ device: device.id }, ctx))}
			>
				Not me
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** A contact's devices, for the host. */
export function TheirDevices({ thing, me, name }: { thing: ThingId; me: string; name: string }) {
	const { line, state } = useLine(thing, me, false);
	const action = useAction();
	if (state === undefined || line === undefined) return null;
	if (state.theirs.length + state.asking.length === 0) return <Text>{name} has none yet.</Text>;
	return (
		<Stack align="stretch" gap="medium">
			<div>
				{state.asking.map((device) => (
					<DeviceLine device={device} key={device.id} note="Asks to be let in">
						<Button
							data-talk-allow=""
							density="compact"
							onClick={() => void action.run(() => line.allow(device))}
						>
							Allow
						</Button>
						<Button
							data-talk-refuse=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => void action.run(() => line.refuse(device))}
						>
							Not them
						</Button>
					</DeviceLine>
				))}
				{state.theirs.map((device) => (
					<DeviceLine device={device} key={device.id}>
						<TakeOut name={device.name} onConfirm={() => line.takeOut(device)} />
					</DeviceLine>
				))}
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
