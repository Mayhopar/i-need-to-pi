// The panel beside a chat: the tabs, one row of tools, the page or what is said instead, a drawer when asked for, and a foot
// that says who is in control.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { CloseSmallIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import styles from "./browser.module.css";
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

export function BrowserPane({ run }: { readonly run: Run }) {
	const { pane, measured, reply, trouble, error, setError, act, look, retry } = useBrowser(run);
	const [drawer, setDrawer] = useState<Drawer>();
	const [panel, setPanel] = useState<DevPanel>("console");
	/** What the last press found on each tab: that of one can come when another is in front. */
	const [elements, setElements] = useState<Readonly<Record<string, string>>>({});
	const shown = shownOf(reply, trouble);
	const state = trouble === undefined ? reply?.state : undefined;
	const active = state?.active ?? "";
	const page = shown === "page" ? state : undefined;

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
				<Toolbar act={act} failed={error !== undefined} onDrawer={setDrawer} state={page} />
			)}
			<Stage
				measured={measured}
				note={
					<>
						{state?.loading ? <Loading /> : null}
						{error === undefined ? null : <Failure error={error} onDismiss={() => setError(undefined)} />}
					</>
				}
			>
				{(room) =>
					shown !== "page" ? (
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
							inspecting={drawer === "tools" && panel === "element"}
							key={active}
							room={room}
							state={page}
						/>
					)
				}
			</Stage>
			{page === undefined ? null : drawer === "tools" ? (
				<DevTools
					element={elements[active]}
					look={look}
					onClose={() => setDrawer(undefined)}
					onPanel={setPanel}
					panel={panel}
					tab={active}
				/>
			) : drawer === "files" ? (
				<Files act={act} onClose={() => setDrawer(undefined)} />
			) : null}
			<Foot act={act} shown={shown} state={state} />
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

/** What the person did last and why it failed, above the foot: there it has room for all its words, in any width. */
function Failure({ error, onDismiss }: { readonly error: string; readonly onDismiss: () => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.failure}>
			<span data-browser-error="" role="alert">
				{t(troubleOf(error))}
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
	act,
}: {
	readonly state: BrowserState | undefined;
	readonly shown: Shown;
	readonly act: Act;
}) {
	const { t } = useMessages(messages);
	const control = useControl(state?.control ?? "idle");
	const words =
		control === "human"
			? t("footHuman")
			: control === "agent"
				? t("footAgent")
				: shown === "page"
					? t("footIdle")
					: undefined;
	return (
		// `data-main-foot`: the panel keeps its own room, so Pi's side area insets nothing and the page goes edge to edge.
		<footer className={styles.foot} data-browser-foot={control} data-main-foot="">
			<output className={styles.words}>{words}</output>
			{control === "human" ? (
				<Button
					className={styles.handBack}
					data-browser-hand-back=""
					hierarchy="secondary"
					onClick={() => act({ action: "resume" })}
				>
					{t("handBack")}
				</Button>
			) : null}
		</footer>
	);
}
