// What the panel says where it has nothing to draw.

import { EmptyState } from "@earendil-works/elanor-react";
import type { FolderPath, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { PlainIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import styles from "./plain.module.css";

/** Where designs are: a chat, and the folder it works in on its machine. */
export type Where = { readonly session: SessionId; readonly machine: MachineId; readonly folder: FolderPath };

export function Said({ title, hint }: { readonly title: string; readonly hint?: string | undefined }) {
	return (
		<EmptyState.Root className={styles.said}>
			<EmptyState.Illustration className={styles.icon}>
				<PlainIcon />
			</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={3}>{title}</EmptyState.Title>
					{hint === undefined ? null : <EmptyState.Description>{hint}</EmptyState.Description>}
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** Why the designs can't be read: the person may not, or it failed. */
export function Refused({
	hold,
}: {
	readonly hold:
		| { readonly kind: "unavailable"; readonly why: string | undefined }
		| { readonly kind: "failed"; readonly error: string };
}) {
	const { t } = useMessages(messages);
	return <Said hint={hold.kind === "failed" ? hold.error : hold.why} title={t("noAccess")} />;
}
