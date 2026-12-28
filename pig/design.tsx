// One design, open: plain in its frame, the file behind it (`sync.ts` says what goes which way), and a line above the canvas
// where something is to be said. Done goes back to the list once the last change is saved.

import { Button, Notice } from "@earendil-works/elanor-react";
import { type Context, uuidv7 } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { draftsOf } from "./drafts.ts";
import { type Edit, piecesOf } from "./edit.ts";
import { editorIn, loaded } from "./frame.ts";
import { dress } from "./look.ts";
import { messages } from "./messages.ts";
import { Design, EDITOR_PATH, PIECE_MAX } from "./own.ts";
import styles from "./pig.module.css";
import { Refused, type Where } from "./said.tsx";
import { type Content, type Saved, type Shown, type Sync, syncOf } from "./sync.ts";

const READ = ["at"] as const;

/** How long the panel waits for Pi before it says so, and before it tries again. */
const PATIENCE_MS = 2000;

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
	const [pane] = useState(() => uuidv7());
	const hold = useHeld(Design, { ...where, file, pane }, READ);
	const { overlap } = useAction();
	const held = hold.kind === "ready" ? hold.held : undefined;

	/** Calls the design's file as it is held now; rejects while it isn't. */
	const call = useEffectEvent(
		async <T,>(run: (design: NonNullable<typeof held>["plain"], ctx: Context) => Promise<T>): Promise<T> => {
			if (held === undefined) throw new Error("pig: no connection");
			const result = await overlap((ctx) => run(held.plain, ctx));
			if (result.kind === "failed") throw new Error(result.error);
			return result.value;
		},
	);
	const calls = {
		load: () => call((design, ctx) => design.load({}, ctx)),
		save: (at: number, { text, ...stretch }: Edit) =>
			call(async (design, ctx) => {
				const pieces = piecesOf(text, PIECE_MAX);
				const [last = ""] = pieces.slice(-1);
				if (pieces.length === 1) return design.save({ at, ...stretch, text: last }, ctx);
				const upload = uuidv7();
				for (const piece of pieces.slice(0, -1)) await design.piece({ upload, text: piece }, ctx);
				return design.save({ at, ...stretch, text: last, pieces: { upload, count: pieces.length - 1 } }, ctx);
			}),
	};
	if (hold.kind === "unavailable") return <Refused hold={hold} />;
	return (
		<Canvas
			at={held?.data.at}
			calls={calls}
			design={[where.machine, where.folder, file].join("\n")}
			failed={hold.kind === "failed" ? hold.error : undefined}
			onBack={onBack}
		/>
	);
}

/** Plain in its frame, over the file `calls` load and save. */
function Canvas({
	at,
	calls,
	design,
	failed,
	onBack,
}: {
	/** The file's newest version heard of. */
	readonly at: number | undefined;
	readonly calls: { load(): Promise<Content>; save(at: number, edit: Edit): Promise<Saved> };
	/** What tells this design from any other, for its draft. */
	readonly design: string;
	/** Why the file can't be read at all. */
	readonly failed: string | undefined;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const frame = useRef<HTMLIFrameElement>(null);
	const sync = useRef<Sync>(undefined);
	const undress = useRef<() => void>(undefined);
	const [state, setState] = useState<Shown>({ kind: "loading" });
	/** Whether the canvas shows a good version, this one or the last. */
	const [open, setOpen] = useState(false);
	/** How often the agent's version landed on the canvas: each time a light goes round it. */
	const [landings, setLandings] = useState(0);
	const back = useEffectEvent(onBack);
	const load = useEffectEvent(calls.load);
	const save = useEffectEvent(calls.save);

	/** Starts at each load of the frame: moving the panel in the page loads it anew. */
	const start = useEffectEvent((page: Window | null) => {
		if (!loaded(page)) return;
		sync.current?.stop();
		undress.current?.();
		undress.current = dress(page);
		setOpen(false);
		const editor = editorIn(page, {
			changed: () => sync.current?.changed(),
			settled: () => sync.current?.settled(),
			done: () => sync.current?.leave(() => back()),
		});
		sync.current = syncOf({
			editor,
			load: () => load(),
			save: (from, edit) => save(from, edit),
			show: (now) => {
				setState(now);
				setOpen(editor.read() !== undefined);
			},
			landed: () => setLandings((before) => before + 1),
			later: (run) => {
				const timer = setTimeout(run, PATIENCE_MS);
				return () => clearTimeout(timer);
			},
			drafts: draftsOf(design),
		});
		if (at !== undefined) sync.current.announced(at);
	});

	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		const loadedAnew = () => start(element.contentWindow);
		element.addEventListener("load", loadedAnew);
		loadedAnew();
		return () => {
			element.removeEventListener("load", loadedAnew);
			sync.current?.stop();
			sync.current = undefined;
			undress.current?.();
			undress.current = undefined;
		};
	}, []);

	useEffect(() => {
		if (at !== undefined) sync.current?.announced(at);
	}, [at]);

	return (
		<div className={styles.design}>
			{failed !== undefined && !open ? (
				<Refused hold={{ kind: "failed", error: failed }} />
			) : (
				<Line onBack={onBack} onRestore={open ? () => sync.current?.restore() : undefined} state={state} />
			)}
			<div className={styles.stage}>
				<iframe
					className={styles.canvas}
					data-main-foot=""
					data-pig-open={open ? "" : undefined}
					inert={wrongFile(state)}
					ref={frame}
					src={EDITOR_PATH}
					title={t("canvas")}
				/>
				{landings === 0 ? null : (
					<span
						aria-hidden="true"
						className={styles.landing}
						data-pig-landed=""
						key={landings}
						onAnimationEnd={() => setLandings(0)}
					/>
				)}
			</div>
		</div>
	);
}

/** What is to be said about the design, over its canvas; nothing while all is well. */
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
		<div className={styles.line} data-pig-state={kind} role={kind === "both" ? "status" : "alert"}>
			<Notice.Root live={false} semantic={kind === "both" ? "information" : "warning"}>
				<Notice.Icon />
				<Notice.Title>
					{kind === "broken" ? t("broken", state.why) : t(kind === "too-large" ? "tooLarge" : kind)}
				</Notice.Title>
			</Notice.Root>
			{wrong && onRestore !== undefined ? (
				<Button data-pig-restore="" density="compact" hierarchy="secondary" onClick={onRestore}>
					{t(kind === "gone" ? "putBack" : "useThis")}
				</Button>
			) : null}
			{wrong ? (
				<Button data-pig-back="" density="compact" hierarchy="tertiary" onClick={onBack}>
					{t("back")}
				</Button>
			) : null}
		</div>
	);
}
