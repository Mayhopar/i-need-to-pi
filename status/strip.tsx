// The strip: one line above a session's input, in the place of Pi's subagents chip (`SubagentsBar`), saying how many
// subagents work (or how many there are, and how many failed), how many files of the main conversation's repository
// are uncommitted and how many commits its branch is ahead of its base. A part with nothing to say isn't drawn; no
// parts, no line. The subagents' parts open their list, the repository's the Changes pane; where the host has no
// opener the part is plain text.
//
// The subagents are read from the session's agent thing on the server, the repository through Pi's version control
// (`Vcs`), as the Changes pane reads it: asked when the line mounts, when a run of any of the session's conversations
// ends and when the window gets the focus back, never by a timer. The last answer stays while the next loads; a read
// that fails or is refused says nothing.

import { type Context, NO_TIME, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { Popover, useAction, useHeld, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useOpenConversation, useSessionSide, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { type ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { AheadIcon, UncommittedIcon } from "./icons.tsx";
import { List } from "./list.tsx";
import { type Counts, countsOf, dueOnFocus, type Git, gitOf, type Part, partsOf } from "./parts.ts";
import styles from "./status.module.css";

/** What the strip reads of the session's agent thing. */
const READ = ["subagents", "conversations"] as const;

/** What the strip holds of the review: nothing of its state, its methods alone. */
const NOTHING = [] as const;

const NO_ROWS: readonly SubagentRow[] = [];

/** The strip of `session` (see the file's head). */
export function Strip({ session }: { readonly session: SessionId }) {
	const hold = useSessionAgent(session, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rows = held?.data.subagents.rows ?? NO_ROWS;
	const busy = held?.data.conversations.rows.filter((row) => row.run.kind === "busy").length ?? 0;
	const counts = useSettled(useCounts(rows));
	const git = useGit(session, useEnds(busy));
	const parts = useMemo(() => partsOf(counts, git), [counts, git]);

	const open = useOpenConversation();
	const side = useSessionSide();
	const popup = usePopup();
	const line = useRef<HTMLDivElement>(null);
	const action = useAction(held);
	const archiver = held?.can.archive;
	const { run } = action;
	const { onOpenChange } = popup;
	const onArchive = useMemo(
		() =>
			archiver &&
			((conversation: ConversationKey) =>
				void run((ctx) => archiver.archiveAgent({ conversation, archived: true }, ctx))),
		[archiver, run],
	);
	const onOpen = useCallback(
		(conversation: ConversationKey) => {
			onOpenChange(false);
			open?.(conversation);
		},
		[onOpenChange, open],
	);
	// The last subagent archived leaves no list to show.
	useEffect(() => {
		if (rows.length === 0) onOpenChange(false);
	}, [rows.length, onOpenChange]);

	if (parts.length === 0) return null;
	return (
		// `data-subagents-bar`: Coding's frame hides the line above the input unless it holds one (its own chip's mark).
		<div className={styles.strip} data-status-strip="" data-subagents-bar="" ref={line}>
			<Popover.Root popup={popup}>
				{parts.map((part) =>
					part.key === "subagents" || part.key === "failed" ? (
						open === undefined ? (
							<PartView key={part.key} part={part} working={counts.running > 0} />
						) : (
							<Popover.Trigger
								key={part.key}
								render={<PartView as="button" part={part} working={counts.running > 0} />}
							/>
						)
					) : (
						<PartView
							key={part.key}
							onClick={side === undefined ? undefined : () => side.open(ChangesPaneToken, undefined)}
							part={part}
							working={false}
						/>
					),
				)}
				<Popover.Portal>
					<Popover.Positioner
						align="start"
						anchor={line}
						className={styles.place}
						collisionAvoidance={{ side: "none" }}
						side="top"
					>
						<Popover.Popup className={styles.tray}>
							<List error={action.error} onArchive={onArchive} onOpen={onOpen} rows={rows} />
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
}

/** One part: a button where a press does something (`onClick`, or `as="button"` for the popover's trigger), else text. */
function PartView({
	part,
	working,
	onClick,
	as,
	...rest
}: {
	readonly part: Part;
	readonly working: boolean;
	readonly onClick?: (() => void) | undefined;
	readonly as?: "button";
}) {
	const inside: ReactNode = (
		<>
			{part.key === "subagents" ? <WorkingMark working={working} /> : null}
			{part.key === "uncommitted" ? <UncommittedIcon /> : null}
			{part.key === "ahead" ? <AheadIcon /> : null}
			<span>{part.text}</span>
		</>
	);
	const marks = { className: styles.part, "data-status-part": part.key, "data-status-tone": part.tone };
	return onClick !== undefined || as === "button" ? (
		<button {...rest} {...marks} onClick={onClick ?? (rest as { onClick?: () => void }).onClick} type="button">
			{inside}
		</button>
	) : (
		<span {...marks}>{inside}</span>
	);
}

/** The subagents' counts: one object while they stay. */
function useCounts(rows: readonly SubagentRow[]): Counts {
	const { running, failed, done } = countsOf(rows, NO_TIME);
	return useMemo(() => ({ running, failed, done }), [running, failed, done]);
}

/** How long the strip keeps a run's look after the last run ended, as Pi's bar does: a subagent steered on never flickers. */
const SETTLE_MS = 1500;

/** The counts shown: the current ones while any runs or none is left, else the last ones with a run for `SETTLE_MS`. */
function useSettled(counts: Counts): Counts {
	const working = counts.running > 0;
	const none = counts.running + counts.failed + counts.done === 0;
	const [rested, setRested] = useState(counts);
	useEffect(() => {
		if (working) {
			setRested(counts);
			return;
		}
		const timer = setTimeout(() => setRested(counts), SETTLE_MS);
		return () => clearTimeout(timer);
	}, [counts, working]);
	return working || none || rested.running === 0 ? counts : rested;
}

/**
 * How often to read the repository again: a count up at each drop of `busy` (a run ended) and at the window's focus,
 * at most once per `FOCUS_REST_MS` after the last count.
 */
function useEnds(busy: number): number {
	const [ends, setEnds] = useState(0);
	const was = useRef(busy);
	const last = useRef<number | null>(null);
	useEffect(() => {
		if (busy < was.current) {
			last.current = Date.now();
			setEnds((count) => count + 1);
		}
		was.current = busy;
	}, [busy]);
	useEffect(() => {
		const onFocus = () => {
			const now = Date.now();
			if (!dueOnFocus(last.current, now)) return;
			last.current = now;
			setEnds((count) => count + 1);
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, []);
	return ends;
}

/** The facts of the repository `session`'s main conversation works in, read again at each `generation`; null: none, or not read. */
function useGit(session: SessionId, generation: number): Git | null {
	const where = useConversationLocation(session, undefined);
	const location = where.kind === "ready" ? where.chosen : null;
	const hold = useHeld(Vcs, { session }, NOTHING);
	const review = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction();
	const [answer, setAnswer] = useState<{ readonly place: string; readonly git: Git | null }>();
	const place = location === null ? undefined : `${session}\n${location.machine}\n${location.folder}`;
	const read = useEffectEvent((at: Location, signal: AbortSignal) =>
		// The signal ends a read no longer wanted on the machine too (a new place, a newer read), as Pi's panes do.
		action.overlap(async (given: Context) => {
			const ctx = withAbortSignal(signal, given);
			const stack = await review!.stack({ at }, ctx);
			if (stack.kind === "none" || signal.aborted) return gitOf(null, null);
			const [first] = stack.stack.revisions;
			const files =
				first?.kind === "working"
					? await review!.files({ at, range: { from: first.revision, to: first.revision } }, ctx)
					: null;
			return gitOf(stack.stack, files);
		}),
	);
	const ready = review !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `generation` asks again; the place stands for the location.
	useEffect(() => {
		if (place === undefined || location === null || !ready) return;
		const aborted = new AbortController();
		void read(location, aborted.signal).then((result) => {
			if (aborted.signal.aborted) return;
			// A failed read keeps what was read before for this place: the line doesn't lose a part to a hiccup.
			if (result.kind === "done") setAnswer({ place, git: result.value });
		});
		return () => aborted.abort();
	}, [place, ready, generation]);
	return answer !== undefined && answer.place === place ? answer.git : null;
}
