// The panel: what a pipeline run is doing, in the free space right of the chat's column, in the chat's own pane.
// Three sections (the run, the agents, the work), as words.ts says them; a press on a Work row unfolds its list below
// it, indented as a role's workers are, and the next press folds it again. The agents are the run's workers and the
// chat's own subagents; where the chat's checkout has no pipeline to speak of, they stand alone for as long as one is
// at work. It never changes the chat's layout: where the margin leaves it too little room, or any view shows right
// of the chat, it is gone (place.ts).
//
// A part of the composer's footer mounts it (web.tsx): the one way into a session's area from another plugin, as the
// bundle's apps use it. That part draws nothing in the footer but a hidden mark, from which the chat's pane and its
// column are found on the page; the panel is drawn into that pane. A reader without Send has no composer, so no panel.
//
// The facts come from the plugin's server part (`PipelineStatus`), which reads the checkout on the chat's machine:
// asked when the panel shows, when a run of any of the session's conversations ends or a subagent comes or goes, when
// the window gets the focus back, and every 20 seconds while the newest run is live and the page is in view. Never
// while the panel is gone. Between reads the times count on by themselves, from the machine's clock at the read. A
// read that fails keeps the last answer; after three in a row the run's row says so and claims nothing more.

import { type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, useOpenConversation, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import type { Pipeline } from "./facts.ts";
import { Icon } from "./icons.tsx";
import { PipelineStatus } from "./own.ts";
import styles from "./pipeline.module.css";
import { type Place, placeOf, TOP } from "./place.ts";
import { type Bar, liveOf, type Row, type Seen, viewOf } from "./words.ts";

/** What the panel reads of the session's agent thing: its subagents, and its conversations' runs. */
const READ = ["subagents", "conversations"] as const;

/** What the panel holds of its server part: nothing of its state, its method alone. */
const NOTHING = [] as const;

const NO_ROWS: readonly SubagentRow[] = [];

/** How often a live run is read again, and the least time between two reads on the window's focus. */
const POLL_MS = 20_000;
const FOCUS_REST_MS = 5_000;

/** After how many failed reads in a row the panel stops claiming anything of the run. */
const FAILURES_MAX = 3;

/**
 * The composer's footer part: nothing in the footer but a hidden mark, and the panel of the session it writes in,
 * where that composer is the chat's own (a subagent's tab has a composer too) on a desktop.
 */
export function Mount({ where }: ComposerButtonProps) {
	const tabs = useSessionTabs();
	const narrow = useNarrowViewport();
	const mark = useRef<HTMLSpanElement>(null);
	const { session } = where;
	if (session === undefined || tabs === undefined || narrow) return null;
	return (
		<>
			<span data-pipeline-mark="" hidden ref={mark} />
			<Placed mark={mark} session={session} tabs={tabs} />
		</>
	);
}

/** The panel where it has a place, drawn into the chat's pane. */
function Placed({
	mark,
	session,
	tabs,
}: {
	readonly mark: RefObject<HTMLElement | null>;
	readonly session: SessionId;
	readonly tabs: SessionTabs;
}) {
	const at = usePlace(mark, tabs);
	if (at === null) return null;
	return createPortal(<Panel place={at.place} session={session} />, at.pane);
}

/**
 * Where the panel stands: the chat's pane (the one holding `mark`), and its place there as measured now; null while
 * there is none (the mark is in another pane, the margin is too small, a view shows right of the chat). Measured again
 * whenever the pane, its column or the area change their size.
 */
function usePlace(
	mark: RefObject<HTMLElement | null>,
	tabs: SessionTabs,
): { readonly pane: HTMLElement; readonly place: Place } | null {
	const [at, setAt] = useState<{ readonly pane: HTMLElement; readonly place: Place } | null>(null);
	const chat = tabs.views.find((view) => view.kind === "transcript")?.pane;
	useLayoutEffect(() => {
		const area = tabs.area.current;
		const pane = mark.current?.closest<HTMLElement>("[data-pane-body][data-pane]") ?? null;
		// The dock stands in the conversation's column: the column is its parent.
		const column = mark.current?.closest("[data-main-foot]")?.parentElement ?? null;
		if (area === null || pane === null || column === null || pane.dataset.pane !== chat) {
			setAt(null);
			return;
		}
		const measure = () => {
			const box = pane.getBoundingClientRect();
			const beside = [...area.querySelectorAll("[data-pane-body][data-pane]")].some((other) => {
				if (other === pane) return false;
				const [shown] = other.getClientRects();
				return shown !== undefined && shown.left >= box.right - 1;
			});
			const place =
				box.width === 0
					? null
					: placeOf({
							paneLeft: box.left,
							paneRight: box.right,
							columnRight: column.getBoundingClientRect().right,
							beside,
						});
			setAt((was) => {
				if (place === null) return null;
				const same =
					was !== null && was.pane === pane && was.place.left === place.left && was.place.width === place.width;
				return same ? was : { pane, place };
			});
		};
		measure();
		const observer = new ResizeObserver(measure);
		for (const element of [area, pane, column]) observer.observe(element);
		window.addEventListener("resize", measure);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", measure);
		};
	}, [mark, tabs, chat]);
	return at;
}

/** The panel of `session` at `place` (see the file's head); nothing while there is nothing to say. */
function Panel({ session, place }: { readonly session: SessionId; readonly place: Place }) {
	const hold = useSessionAgent(session, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rows = held?.data.subagents.rows ?? NO_ROWS;
	const busy = held?.data.conversations.rows.filter((row) => row.run.kind === "busy").length ?? 0;
	const seen = useMemo(
		() =>
			new Map<string, Seen>(
				rows.map((row) => [
					row.name,
					{ kind: row.run.kind, lastActivityAt: row.lastActivityAt, conversation: row.conversation },
				]),
			),
		[rows],
	);
	const read = usePipeline(session, useAsks(busy, rows.length));
	const facts = read?.facts ?? null;
	const live = facts !== null && facts.run !== null && liveOf(facts.run, facts.now);
	const clock = useClock(live ? 1_000 : 30_000);
	const open = useOpenConversation();
	// Nothing before the first answer: the panel never shows its agents alone and then grows a run above them.
	if (read === undefined) return null;
	// The machine's clock now: its clock at the read, and what passed here since the answer came. With no pipeline
	// there is no such answer: this page's clock, which is what Pi's own times of the subagents are read against.
	const now = facts === null ? clock : facts.now + Math.max(0, clock - read.at);
	const view = viewOf(facts, seen, now, place.tight, read.failures >= FAILURES_MAX);
	if (view === null) return null;
	return (
		<aside
			aria-label="Pipeline"
			className={styles.panel}
			data-pipeline-panel=""
			data-tight={place.tight ? "" : undefined}
			style={{ insetBlockStart: TOP, left: place.left, inlineSize: place.width }}
		>
			{view.run === null ? null : (
				<Section label="Pipeline">
					<RowView row={view.run} />
					{view.note === null ? null : (
						<div className={styles.note} data-pipeline-note="" title={view.note}>
							{view.note}
						</div>
					)}
				</Section>
			)}
			<Section label={view.agents.label}>
				{view.agents.rows.map((row) => (
					<div key={row.key}>
						<RowView row={row} />
						<Children
							onOpen={open === undefined ? undefined : (conversation) => open(conversation as ConversationKey)}
							rows={row.children}
						/>
					</div>
				))}
			</Section>
			{view.work.length === 0 ? null : (
				<Section label="Work">
					{view.work.map((row) =>
						row.folds === true ? (
							<Folding key={row.key} row={row} session={session} />
						) : (
							<RowView key={row.key} row={row} />
						),
					)}
				</Section>
			)}
		</aside>
	);
}

function Section({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<section className={styles.section}>
			<div className={styles.label}>{label}</div>
			{children}
		</section>
	);
}

/**
 * A row's icon (where it has one), name and words. A child's name gives way where it doesn't fit and keeps its end
 * (task names mostly differ there), or its start where the row says so (a run's name).
 */
function Inside({ row, child }: { readonly row: Row; readonly child: boolean }) {
	return (
		<>
			{row.icon === null ? null : (
				<span className={styles.icon}>
					{row.icon === "working" ? <WorkingMark working /> : <Icon name={row.icon} />}
				</span>
			)}
			{!child ? (
				<span className={styles.name}>{row.name}</span>
			) : row.keeps === "start" ? (
				<span className={styles.startName}>{row.name}</span>
			) : (
				<span className={styles.endName}>
					<bdi>{row.name}</bdi>
				</span>
			)}
			{row.bar === undefined ? null : <BarView bar={row.bar} />}
			{row.value === "" ? null : <span className={styles.value}>{row.value}</span>}
		</>
	);
}

/** One row: a button where a press does something (`onPress`; `expanded`: it folds a list, open or not), else text. */
function RowView({
	row,
	child = false,
	onPress,
	expanded,
}: {
	readonly row: Row;
	readonly child?: boolean;
	readonly onPress?: (() => void) | undefined;
	readonly expanded?: boolean;
}) {
	const marks = {
		className: styles.row,
		"data-child": child ? "" : undefined,
		"data-heading": row.heading === true ? "" : undefined,
		"data-pipeline-row": row.key,
		"data-tone": row.tone,
		title: row.title,
	};
	return onPress === undefined ? (
		<div {...marks}>
			<Inside child={child} row={row} />
		</div>
	) : (
		<button {...marks} aria-expanded={expanded} onClick={onPress} type="button">
			<Inside child={child} row={row} />
		</button>
	);
}

/**
 * The rows hung under a row, indented on a thin line: a role's workers, a Work row's list. A worker that is a
 * subagent of this session opens its tab at a press (`onOpen`).
 */
function Children({
	rows,
	onOpen,
}: {
	readonly rows: readonly Row[] | undefined;
	readonly onOpen?: ((conversation: string) => void) | undefined;
}) {
	if (rows === undefined || rows.length === 0) return null;
	return (
		<div className={styles.children}>
			{rows.map((child) => {
				const { conversation } = child;
				return (
					<RowView
						child
						key={child.key}
						onPress={conversation === undefined || onOpen === undefined ? undefined : () => onOpen(conversation)}
						row={child}
					/>
				);
			})}
		</div>
	);
}

/** The rows unfolded now, by session and row: a panel that was gone comes back as it was left. */
const unfolded = new Set<string>();

/** A row of Work that folds its list: a press shows it below, the next one folds it again. */
function Folding({ row, session }: { readonly row: Row; readonly session: SessionId }) {
	const key = `${session}\n${row.key}`;
	const [open, setOpen] = useState(() => unfolded.has(key));
	const toggle = () => {
		if (open) unfolded.delete(key);
		else unfolded.add(key);
		setOpen(!open);
	};
	return (
		<div>
			<RowView expanded={open} onPress={toggle} row={row} />
			{open ? <Children rows={row.children} /> : null}
		</div>
	);
}

/** The tasks' bar: a segment per group that has any, each as wide as its share. */
function BarView({ bar }: { readonly bar: Bar }) {
	const parts = [
		["accepted", bar.accepted],
		["active", bar.active],
		["bad", bar.bad],
		["pending", bar.pending],
	] as const;
	return (
		<span aria-hidden="true" className={styles.bar}>
			{parts.map(([part, count]) =>
				count > 0 ? <span data-part={part} key={part} style={{ flexGrow: count }} /> : null,
			)}
		</span>
	);
}

/** The time here, a step each `step` ms: what the words' times count by. */
function useClock(step: number): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), step);
		return () => clearInterval(timer);
	}, [step]);
	return now;
}

/**
 * A count up at each reason to read again but the clock's: a run of one of the session's conversations ended (`busy`
 * dropped), a subagent came or went (`subagents` changed), the window got the focus back (rested).
 */
function useAsks(busy: number, subagents: number): number {
	const [asks, setAsks] = useState(0);
	const was = useRef({ busy, subagents });
	useEffect(() => {
		if (busy < was.current.busy || subagents !== was.current.subagents) setAsks((count) => count + 1);
		was.current = { busy, subagents };
	}, [busy, subagents]);
	useEffect(() => {
		let last = 0;
		const onFocus = () => {
			const now = Date.now();
			if (now - last < FOCUS_REST_MS) return;
			last = now;
			setAsks((count) => count + 1);
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, []);
	return asks;
}

/**
 * An answer as the page keeps it: the facts (null: the checkout has no pipeline), when they came (this page's clock),
 * and the failed reads since.
 */
type Read = { readonly facts: Pipeline | null; readonly at: number; readonly failures: number };

/** The last answer per place (session, machine and folder): a panel coming back shows it at once, then reads. */
const kept = new Map<string, Read>();

/**
 * The pipeline of the checkout `session`'s main conversation works in: read at each of `asks`, and every `POLL_MS`
 * while the newest run is live and the page is in view. Undefined: not read yet.
 */
function usePipeline(session: SessionId, asks: number): Read | undefined {
	const where = useConversationLocation(session, undefined);
	const location = where.kind === "ready" ? where.chosen : null;
	const hold = useHeld(PipelineStatus, { session }, NOTHING);
	const status = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction();
	const place = location === null ? undefined : `${session}\n${location.machine}\n${location.folder}`;
	const [answer, setAnswer] = useState<{ readonly place: string; readonly read: Read | undefined }>();
	const [polls, setPolls] = useState(0);
	const now =
		answer !== undefined && answer.place === place ? answer.read : place === undefined ? undefined : kept.get(place);
	const facts = now?.facts ?? null;
	const live =
		now !== undefined && facts !== null && facts.run !== null && liveOf(facts.run, facts.now + (Date.now() - now.at));
	const ask = useEffectEvent((at: Location, signal: AbortSignal) =>
		// The signal ends a read no longer wanted on the machine too (a new place, a newer read).
		action.overlap(async (given: Context) => status!.read({ at }, withAbortSignal(signal, given))),
	);
	const ready = status !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asks` and `polls` ask again; the place stands for the location.
	useEffect(() => {
		if (place === undefined || location === null || !ready) return;
		const aborted = new AbortController();
		void ask(location, aborted.signal).then((result) => {
			if (aborted.signal.aborted) return;
			const before = kept.get(place);
			const read: Read | undefined =
				result.kind !== "done"
					? // A failed read keeps what was read before, and counts.
						before === undefined
						? undefined
						: { ...before, failures: before.failures + 1 }
					: { facts: result.value.kind === "none" ? null : result.value, at: Date.now(), failures: 0 };
			if (read === undefined) kept.delete(place);
			else kept.set(place, read);
			setAnswer({ place, read });
		});
		return () => aborted.abort();
	}, [place, ready, asks, polls]);
	useEffect(() => {
		if (!live) return;
		const again = () => {
			if (document.visibilityState === "visible") setPolls((count) => count + 1);
		};
		const timer = setInterval(again, POLL_MS);
		document.addEventListener("visibilitychange", again);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", again);
		};
	}, [live]);
	return now;
}
