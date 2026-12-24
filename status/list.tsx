// The subagents' list the strip opens: those not archived, the running ones first, then the newest activity first. A
// row's press opens its subagent's tab; Archive on a row where the reader may. Pi's own list has more (a search, the
// archived ones, Archive all): a replaced bar can't draw it.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { ArchiveIcon } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./status.module.css";

/** `rows` in the list's order. */
export function ordered(rows: readonly SubagentRow[]): readonly SubagentRow[] {
	return rows.toSorted(
		(a, b) => Number(b.run.kind === "busy") - Number(a.run.kind === "busy") || b.lastActivityAt - a.lastActivityAt,
	);
}

export function List({
	rows,
	error,
	onOpen,
	onArchive,
}: {
	readonly rows: readonly SubagentRow[];
	/** Why the last Archive failed. */
	readonly error: string | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	/** None: the reader may not archive. */
	readonly onArchive: ((conversation: ConversationKey) => void) | undefined;
}) {
	return (
		<div data-status-list="">
			<div className={styles.title}>Subagents</div>
			{error === undefined ? null : <div className={styles.error}>{error}</div>}
			{ordered(rows).map((row) => (
				<div className={styles.row} key={row.conversation}>
					<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
						<WorkingMark working={row.run.kind === "busy"} />
						<span className={styles.name}>{row.name}</span>
						{row.run.kind === "failed" ? <span className={styles.failed}>failed</span> : null}
					</button>
					{onArchive === undefined ? null : (
						<button
							aria-label={`Archive ${row.name}`}
							className={styles.archive}
							onClick={() => onArchive(row.conversation)}
							title="Archive"
							type="button"
						>
							<ArchiveIcon />
						</button>
					)}
				</div>
			))}
		</div>
	);
}
