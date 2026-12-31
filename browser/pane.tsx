// The panel beside a chat: the tabs, one row of tools, the page or what is said instead, a drawer when asked for, and a foot
// that says who is in control.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { CloseSmallIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./browser.module.css";
import { CommentLayer, type Comments, deskOf, Kept, type Send, useComments } from "./comments.tsx";
import { messages } from "./messages.ts";
import type { BrowserState, Command } from "./protocol.ts";
import { drawsTabs, firstLine, type Shown, shownOf, troubleOf } from "./rules.ts";
import { Said } from "./said.tsx";
import { Screen, Stage } from "./stage.tsx";
import { type Drawer, Tabs, Tip, Toolbar } from "./toolbar.tsx";
import { type DevPanel, DevTools, Files } from "./tools.tsx";
import { type Act, type Run, useBrowser } from "./use-browser.ts";

/** The panel before its browser can be asked: `shown`, in the same place it will be in. */
export function Waiting({ shown, children }: { readonly shown: Shown; readonly children: ReactNode }) {
	return (
		<div className={styles.pane} data-browser-pane="" data-browser-state={shown}>
			<div className={styles.bar} />
			<div className={styles.stage}>{children}</div>
			<div className={styles.foot} data-main-foot="" />
		</div>
	);
}

export function BrowserPane({
	chat,
	run,
	send,
}: {
	/** Whose comments these are: they outlast the panel. */
	readonly chat: string;
	readonly run: Run;
	readonly send: Send;
}) {
	const desk = deskOf(chat);
	const { pane, measured, pinned, commented, reply, trouble, error, setError, act, look, retry } = useBrowser(
		run,
		desk.now.on,
	);
	const [drawer, setDrawer] = useState<Drawer>();
	const [panel, setPanel] = useState<DevPanel>("console");
	/** What the last press found on each tab: that of one can come when another is in front. */
	const [elements, setElements] = useState<Readonly<Record<string, string>>>({});
	const { t } = useMessages(messages);
	const shown = shownOf(reply, trouble);
	const state = trouble === undefined ? reply?.state : undefined;
	const active = state?.active ?? "";
	const page = shown === "page" ? state : undefined;
	const comments = useComments({ desk, state, page: page !== undefined, act, pinned, commented, send });
	const toPage = () =>
		pane.current?.querySelector<HTMLElement>("[data-browser-screen]")?.focus({ preventScroll: true });

	const onPage = (command: Command) =>
		act(command, ({ result }) => {
			if (command.action === "inspect") setElements((all) => ({ ...all, [active]: String(result) }));
		});
	return (
		<div className={styles.pane} data-browser-pane="" data-browser-state={shown} ref={pane}>
			{state !== undefined && drawsTabs(state) ? <Tabs act={act} state={state} /> : null}
			{page === undefined ? (
				// Its place is kept, so the first page has its size from the start.
				<div className={styles.bar} />
			) : (
				<Toolbar
					act={act}
					failed={error !== undefined}
					commenting={comments.on}
					onComment={() => {
						if (comments.on) return comments.leave();
						// One thing at a time: a press says what to comment on now, not what is there.
						if (panel === "element") setPanel("console");
						comments.start();
					}}
					onDrawer={(next) => {
						if (comments.on) comments.leave();
						setDrawer(next);
					}}
					state={page}
				/>
			)}
			<Stage
				measured={measured}
				writing={comments.card !== undefined}
				note={
					<>
						{state?.loading ? <Loading /> : null}
						{error !== undefined ? (
							<Failure onDismiss={() => setError(undefined)} says={t(troubleOf(error))} />
						) : comments.failure !== undefined ? (
							<Failure onDismiss={comments.dismiss} says={t("notSent", comments.failure)} />
						) : null}
					</>
				}
			>
				{(room) => (
					<>
						{shown !== "page" ? (
							<Said
								act={act}
								failed={error !== undefined}
								install={() => look({ action: "install" }, retry)}
								reply={reply}
								retry={retry}
								shown={shown}
								trouble={trouble === undefined ? undefined : firstLine(trouble)}
							/>
						) : page === undefined || room === undefined ? null : (
							<Screen
								act={onPage}
								comment={
									comments.on
										? {
												pick: comments.pick,
												drag: comments.setArea,
												card: comments.card !== undefined,
												words: comments.card !== undefined && comments.card.text.trim() !== "",
												escape: comments.card ? comments.drop : comments.leave,
											}
										: undefined
								}
								inspecting={drawer === "tools" && panel === "element"}
								key={active}
								room={room}
								state={page}
							/>
						)}
						{room !== undefined && (comments.card || (comments.on && page)) ? (
							<CommentLayer
								comments={comments}
								room={room}
								state={comments.on ? page : undefined}
								toPage={toPage}
							/>
						) : null}
					</>
				)}
			</Stage>
			{page === undefined ? null : drawer === "tools" ? (
				<DevTools
					element={elements[active]}
					look={look}
					onClose={() => setDrawer(undefined)}
					onPanel={(next) => {
						if (next === "element" && comments.on) comments.leave();
						setPanel(next);
					}}
					panel={panel}
					tab={active}
				/>
			) : drawer === "files" ? (
				<Files act={act} onClose={() => setDrawer(undefined)} />
			) : null}
			<Foot act={act} comments={comments} shown={shown} state={state} />
		</div>
	);
}

/** Who is in control, Pi for a second longer than it was: its short calls would flicker. */
function useControl(now: BrowserState["control"]): BrowserState["control"] {
	const [held, setHeld] = useState(now);
	const lingers = held === "agent" && now === "idle";
	if (held !== now && !lingers) setHeld(now);
	useEffect(() => {
		if (!lingers) return;
		const timer = setTimeout(() => setHeld("idle"), 1000);
		return () => clearTimeout(timer);
	}, [lingers]);
	return lingers ? held : now;
}

/** An address is on its way: a line below the tools, over the page, once it takes a moment. */
function Loading() {
	const { t } = useMessages(messages);
	return <div aria-label={t("loading")} className={styles.loading} data-browser-loading="" role="progressbar" />;
}

/**
 * What the person did last and why it failed, above the foot: there it has room for all its words, in any width. Beside a
 * card it stands where more is free, above or below, and has that much room; a card in a low stage leaves it some.
 */
function Failure({ says, onDismiss }: { readonly says: string; readonly onDismiss: () => void }) {
	const { t } = useMessages(messages);
	const notice = useRef<HTMLDivElement>(null);
	// After every render: the card comes, goes and moves without a word to this one.
	useLayoutEffect(() => {
		const element = notice.current;
		const stage = element?.parentElement;
		if (!element || !stage) return;
		const place = () => {
			const card = stage.querySelector("[data-browser-card]");
			const all = stage.getBoundingClientRect();
			const box = card?.getBoundingClientRect();
			const above = box ? box.top - all.top : 0;
			const below = box ? all.bottom - box.bottom : all.height;
			element.toggleAttribute("data-above", above > below);
			element.style.setProperty("--free", `${Math.max(above, below)}px`);
			stage.style.setProperty("--notice", `${element.offsetHeight}px`);
		};
		place();
		const observer = new ResizeObserver(place);
		for (const each of [stage, element, stage.querySelector("[data-browser-card]")]) if (each) observer.observe(each);
		return () => {
			observer.disconnect();
			stage.style.removeProperty("--notice");
		};
	});
	return (
		<div className={styles.failure} ref={notice}>
			<span data-browser-error="" role="alert">
				{says}
			</span>
			<Tip label={t("dismiss")}>
				<IconButton aria-label={t("dismiss")} density="compact" hierarchy="tertiary" onClick={onDismiss}>
					<CloseSmallIcon />
				</IconButton>
			</Tip>
		</div>
	);
}

function Foot({
	state,
	shown,
	comments,
	act,
}: {
	readonly state: BrowserState | undefined;
	readonly shown: Shown;
	readonly comments: Comments;
	readonly act: Act;
}) {
	const { t } = useMessages(messages);
	const control = useControl(state?.control ?? "idle");
	const words = comments.sending ? (
		t("sending")
	) : comments.on && shown === "page" ? (
		<>
			<span className={styles.long}>{t("footComment")}</span>
			<span className={styles.short}>{t("footCommentShort")}</span>
		</>
	) : comments.sent && control !== "agent" ? (
		t("sent")
	) : control === "human" ? (
		t("footHuman")
	) : control === "agent" && shown !== "ended" ? (
		// Not of a page that stopped while Pi was at it.
		t("footAgent")
	) : shown === "page" ? (
		t("footIdle")
	) : undefined;
	return (
		// `data-main-foot`: the panel keeps its own room, so Pi's side area insets nothing and the page goes edge to edge.
		<footer
			className={styles.foot}
			data-browser-foot={control}
			data-kept={comments.notes.length > 0 ? "" : undefined}
			data-main-foot=""
		>
			<output className={styles.words}>{words}</output>
			{comments.notes.length > 0 ? <Kept comments={comments} state={state} /> : null}
			{control === "human" ? (
				<Button
					className={styles.handBack}
					data-browser-hand-back=""
					hierarchy="secondary"
					onClick={() => {
						if (comments.on) comments.leave();
						act({ action: "resume" });
					}}
				>
					{t("handBack")}
				</Button>
			) : null}
		</footer>
	);
}
