// The panel beside a chat: the designs of the folder the chat works in, or the one its address names, open.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { DesignView } from "./design.tsx";
import { DesignList } from "./list.tsx";
import { messages } from "./messages.ts";
import styles from "./plain.module.css";
import { Said } from "./said.tsx";

export function PlainPane({ session, conversation, route }: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	const at = useFolder(session, conversation);
	const file = route.value;
	return (
		<div className={styles.pane} data-plain-pane="">
			{at === undefined ? null : at === null ? (
				<Said hint={t("noFolderHint")} title={t("noFolder")} />
			) : file === undefined ? (
				<DesignList
					key={`${at.machine}\n${at.folder}`}
					onOpen={(chosen) => route.go(chosen)}
					where={{ session, machine: at.machine, folder: at.folder }}
				/>
			) : (
				<DesignView
					file={file}
					key={`${at.machine}\n${at.folder}\n${file}`}
					onBack={() => route.go(undefined)}
					where={{ session, machine: at.machine, folder: at.folder }}
				/>
			)}
		</div>
	);
}

/**
 * Where the chat works; `null`: nowhere, `undefined`: not known yet. The last known one while Pi is away: the design that
 * is open there stays.
 */
function useFolder(
	session: SidePartProps<unknown>["session"],
	conversation: SidePartProps<unknown>["conversation"],
): Location | null | undefined {
	const where = useConversationLocation(session, conversation);
	const now = where.kind === "ready" ? where.chosen : undefined;
	const [known, setKnown] = useState(now);
	if (now !== undefined && (now?.machine !== known?.machine || now?.folder !== known?.folder || known === undefined))
		setKnown(now);
	return now ?? (now === null ? null : known);
}
