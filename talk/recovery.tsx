// The recovery code, shown once over whatever the page shows: the sheet it was made in goes as this browser counts as
// one of the person's devices, so the code can't live there. Closed before the person said they saved it, the sidebar
// says so (contacts.tsx) until there is a new one.

import { Button, Checkbox, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import { SheetFrame } from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
import { useState, useSyncExternalStore } from "react";
import styles from "./talk.module.css";
import { vaultOf } from "./vault.ts";

type Made = { readonly person: string; readonly code: string };

let made: Made | undefined;
let unsaved = new Set<string>();
const listeners = new Set<() => void>();
const tell = () => {
	for (const each of listeners) each();
};
const subscribe = (changed: () => void) => {
	listeners.add(changed);
	return () => void listeners.delete(changed);
};

const UNSAVED = "unsaved-code";
const note = async (person: string, is: boolean) => {
	unsaved = new Set(is ? [...unsaved, person] : [...unsaved].filter((each) => each !== person));
	tell();
	await vaultOf(person).remember(UNSAVED, is ? "1" : undefined);
};

/** Shows person `person`'s new code `code`, which nothing keeps. */
export async function showCode(person: string, code: string): Promise<void> {
	made = { person, code };
	await note(person, true);
}

/** Whether person `person` closed their code without saying they saved it, on this browser. */
export function useUnsaved(person: string): boolean {
	const [asked, setAsked] = useState<string>();
	if (asked !== person) {
		setAsked(person);
		void vaultOf(person)
			.recall(UNSAVED)
			.then((is) => {
				if (is === undefined || unsaved.has(person)) return;
				unsaved = new Set([...unsaved, person]);
				tell();
			})
			.catch(() => {});
	}
	const is = useSyncExternalStore(subscribe, () => unsaved.has(person));
	const shown = useSyncExternalStore(subscribe, () => made !== undefined);
	return is && !shown;
}

export function RecoverySheet() {
	const shown = useSyncExternalStore(subscribe, () => made);
	return shown === undefined ? null : <Shown key={shown.code} {...shown} />;
}

function Shown({ person, code }: Made) {
	const [saved, setSaved] = useState(false);
	const { sheet, open } = useDialog(() => {
		made = undefined;
		tell();
	});
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title="Your recovery code">
			<Stack align="stretch" gap="medium">
				<Text>
					It is the way back to your conversations if you ever lose every device, and it is shown only now. Keep it
					where you keep passwords.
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
					<Button
						data-talk-continue=""
						disabled={!saved}
						onClick={() => {
							void note(person, false);
							sheet.close();
						}}
					>
						Continue
					</Button>
				</div>
			</Stack>
		</SheetFrame>
	);
}
