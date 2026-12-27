// One design, open: plain in its frame, the file behind it (`sync.ts` says what goes which way), and a line above the canvas
// where something is wrong with the file. Done goes back to the list once the last change is saved.

import { Button, Notice } from "@earendil-works/elanor-react";
import { type Context, uuidv7 } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { piecesOf } from "./edit.ts";
import { editorIn, loaded } from "./frame.ts";
import { messages } from "./messages.ts";
import { Design, EDITOR_PATH, PIECE_MAX } from "./own.ts";
import styles from "./plain.module.css";
import { Refused, type Where } from "./said.tsx";
import { type Shown, type Sync, syncOf } from "./sync.ts";

const READ = ["at"] as const;

/** How long a change that could not be saved waits before the next try. */
const AGAIN_MS = 2000;

/** Whether it is the file that is wrong, so the canvas shows an older version and waits. */
const wrongFile = ({ kind }: Shown) => kind === "broken" || kind === "gone" || kind === "too-large";

export function DesignView({
	where,
	file,
	onBack,
}: {
	readonly where: Where;
	readonly file: string;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const [pane] = useState(() => uuidv7());
	const hold = useHeld(Design, { ...where, file, pane }, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const at = held?.data.at;
	const frame = useRef<HTMLIFrameElement>(null);
	const sync = useRef<Sync>(undefined);
	const leaving = useRef(false);
	const [state, setState] = useState<Shown>({ kind: "loading" });
	/** Whether the canvas shows a good version, this one or the last. */
	const [open, setOpen] = useState(false);
	const { overlap } = useAction();

	/** Calls the design's file as it is held now; rejects while it isn't. */
	const call = useEffectEvent(
		async <T,>(run: (design: NonNullable<typeof held>["plain"], ctx: Context) => Promise<T>): Promise<T> => {
			if (held === undefined) throw new Error("plain: no connection");
			const result = await overlap((ctx) => run(held.plain, ctx));
			if (result.kind === "failed") throw new Error(result.error);
			return result.value;
		},
	);
	const back = useEffectEvent(onBack);
	const newest = useEffectEvent(() => at);

	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		/** Starts at each load of the frame: moving the panel in the page loads it anew. */
		const start = () => {
			const page = element.contentWindow;
			if (!loaded(page)) return;
			sync.current?.stop();
			setOpen(false);
			const editor = editorIn(page, {
				changed: () => sync.current?.changed(),
				settled: () => sync.current?.settled(),
				done: () => {
					leaving.current = true;
					sync.current?.changed();
				},
			});
			sync.current = syncOf({
				editor,
				load: () => call((design, ctx) => design.load({}, ctx)),
				save: (from, { text, ...stretch }) =>
					call(async (design, ctx) => {
						const pieces = piecesOf(text, PIECE_MAX);
						for (const [index, piece] of pieces.slice(0, -1).entries())
							await design.piece({ first: index === 0, text: piece }, ctx);
						return design.save({ at: from, ...stretch, text: pieces.at(-1) ?? "" }, ctx);
					}),
				show: (now) => {
					setState(now);
					setOpen(editor.read() !== undefined);
					// Done waits for the last change; where that can't be saved, the panel stays and says so.
					if (leaving.current && now.kind === "fine") back();
					leaving.current = false;
				},
				later: (run) => {
					const timer = setTimeout(run, AGAIN_MS);
					return () => clearTimeout(timer);
				},
			});
			const known = newest();
			if (known !== undefined) sync.current.announced(known);
		};
		element.addEventListener("load", start);
		start();
		return () => {
			element.removeEventListener("load", start);
			sync.current?.stop();
			sync.current = undefined;
		};
	}, []);

	useEffect(() => {
		if (at !== undefined) sync.current?.announced(at);
	}, [at]);

	if (hold.kind === "unavailable") return <Refused hold={hold} />;
	const wrong = wrongFile(state);
	return (
		<div className={styles.design}>
			<Line onBack={onBack} onRestore={open ? () => sync.current?.restore() : undefined} state={state} />
			<iframe
				className={styles.canvas}
				data-main-foot=""
				data-plain-open={open ? "" : undefined}
				inert={wrong}
				ref={frame}
				src={EDITOR_PATH}
				title={t("canvas")}
			/>
		</div>
	);
}

/** What is wrong with the design, over its canvas; nothing while all is well. */
function Line({
	state,
	onRestore,
	onBack,
}: {
	readonly state: Shown;
	/** Writes the version on the canvas over the file; none where the design never opened. */
	readonly onRestore: (() => void) | undefined;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const { kind } = state;
	if (kind === "loading" || kind === "fine") return null;
	const wrong = wrongFile(state);
	return (
		<div className={styles.line} data-plain-state={kind} role="alert">
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>
					{kind === "broken" ? t("broken", state.why) : t(kind === "too-large" ? "tooLarge" : kind)}
				</Notice.Title>
			</Notice.Root>
			{wrong && onRestore !== undefined ? (
				<Button
					data-plain-restore=""
					density="compact"
					hierarchy="secondary"
					semantic="neutral"
					onClick={onRestore}
				>
					{t(kind === "gone" ? "putBack" : "useThis")}
				</Button>
			) : null}
			{wrong ? (
				<Button data-plain-back="" density="compact" hierarchy="tertiary" onClick={onBack}>
					{t("back")}
				</Button>
			) : null}
		</div>
	);
}
