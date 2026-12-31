// The page: its picture, and what the person does on it, sent in the page's own pixels.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
	type WheelEvent,
} from "react";
import styles from "./browser.module.css";
import { messages } from "./messages.ts";
import type { BrowserState, Command, Point, Region, Viewport } from "./protocol.ts";
import { dragged, drawnIn } from "./rules.ts";

/** The room between the toolbar and the foot. Measured in every state, so the first page already has its size. */
export function Stage({
	measured,
	writing,
	note,
	children,
}: {
	readonly measured: (size: Viewport) => void;
	/** A comment's card is open. */
	readonly writing: boolean;
	/** Lies over the page. */
	readonly note: ReactNode;
	readonly children: (room: Viewport | undefined) => ReactNode;
}) {
	const stage = useRef<HTMLDivElement>(null);
	const [room, setRoom] = useState<Viewport>();
	const tell = useEffectEvent(measured);
	useLayoutEffect(() => {
		const element = stage.current;
		if (element === null) return;
		const observer = new ResizeObserver(() => {
			const { width, height } = element.getBoundingClientRect();
			// A panel behind another tab has no room, which says nothing about the page.
			if (width === 0 || height === 0) return;
			setRoom({ width, height });
			tell({ width, height });
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a press here does nothing, and that is all it is heard for.
		<div
			className={styles.stage}
			// What is around the card's field takes no focus from it. The open card's pin is the pressed one.
			onMouseDown={({ target, nativeEvent }) => {
				if (!writing || !(target instanceof Element)) return;
				if (!target.closest("button:not([aria-pressed=true]), textarea")) nativeEvent.preventDefault();
			}}
			ref={stage}
			// Pi Roam gives a press on what can have no focus to the whole panel.
			tabIndex={writing ? -1 : undefined}
		>
			{children(room)}
			{note}
		</div>
	);
}

/** Where on the page the pointer is, in the page's CSS pixels, not the panel's. */
function pointOf(event: PointerEvent | WheelEvent, page: Viewport): Point {
	const box = event.currentTarget.getBoundingClientRect();
	const pixel = (offset: number, drawn: number, actual: number) =>
		Math.max(0, Math.min(actual - 1, Math.floor((offset * actual) / drawn)));
	return {
		x: pixel(event.clientX - box.left, box.width, page.width),
		y: pixel(event.clientY - box.top, box.height, page.height),
	};
}

function keyCommand(event: KeyboardEvent): Command | undefined {
	const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
	if (event.nativeEvent.isComposing || ["Shift", "Control", "Alt", "Meta", "Dead", "Process"].includes(key)) return;
	if ((metaKey || ctrlKey) && key.toLowerCase() === "v") return; // The paste itself brings the text.
	if (!ctrlKey && !metaKey && [...key].length === 1) return { action: "type", text: key };
	const chord = [ctrlKey && "Control", metaKey && "Meta", altKey && "Alt", shiftKey && "Shift", key];
	return { action: "key", key: chord.filter(Boolean).join("+") };
}

export function Screen({
	state,
	room,
	inspecting,
	comment,
	act,
}: {
	readonly state: BrowserState;
	readonly room: Viewport;
	/** A press says what is there and doesn't reach the page. */
	readonly inspecting: boolean;
	/** Somebody comments: a press or a drag says on what, and doesn't reach the page either. */
	readonly comment:
		| {
				readonly pick: (place: Point | Region) => void;
				/** The area so far, while it is dragged. */
				readonly drag: (area: Region | undefined) => void;
				/** A card is open: a press on the page leaves the focus in its field. */
				readonly card: boolean;
				/** The card has words in it: a press does nothing. */
				readonly words: boolean;
				/** Escape on the page: drops the card, or ends commenting without one. */
				readonly escape: () => void;
		  }
		| undefined;
	readonly act: (command: Command) => void;
}) {
	const { t } = useMessages(messages);
	const { viewport, frame, fitPane, control } = state;
	const pressed = useRef(false);
	const from = useRef<Point>({ x: 0, y: 0 });
	const watching = inspecting || comment !== undefined;
	const drawn = drawnIn(state, room);

	function pointer(event: PointerEvent<HTMLDivElement>, phase: "down" | "move" | "up") {
		// Moving over the page is no use of it, so it takes nothing from Pi.
		if (phase !== "down" && !pressed.current && !(phase === "move" && control === "human" && !watching)) return;
		if (comment && phase === "down" && (event.button !== 0 || comment.words)) return;
		const at = pointOf(event, viewport);
		if (phase === "down") {
			if (!comment?.card) event.currentTarget.focus({ preventScroll: true });
			event.currentTarget.setPointerCapture(event.pointerId);
			pressed.current = true;
			from.current = at;
		}
		if (phase === "up") pressed.current = false;
		if (comment) {
			const area = dragged(from.current, at);
			comment.drag(phase === "move" ? area : undefined);
			if (phase === "up") comment.pick(area ?? from.current);
			return;
		}
		if (inspecting) {
			if (phase === "up") act({ action: "inspect", ...at });
			return;
		}
		const button = event.button === 2 ? "right" : event.button === 1 ? "middle" : "left";
		act({ action: "mouse", event: phase, ...at, button });
	}

	if (frame === undefined) return null;
	return (
		<div
			aria-label={t("page")}
			className={styles.screen}
			data-browser-screen=""
			data-fixed={fitPane ? undefined : ""}
			data-watching={watching ? "" : undefined}
			onContextMenu={(event) => event.preventDefault()}
			onKeyDown={(event) => {
				if (comment && event.key === "Escape") comment.escape();
				if (watching) return;
				if (event.key === "Escape") event.currentTarget.blur();
				const command = keyCommand(event);
				if (command === undefined) return;
				event.preventDefault();
				event.stopPropagation();
				act(command);
			}}
			onPaste={(event) => {
				if (watching) return;
				event.preventDefault();
				act({ action: "type", text: event.clipboardData.getData("text/plain") });
			}}
			onPointerCancel={(event) => {
				if (!watching) return pointer(event, "up");
				pressed.current = false;
				comment?.drag(undefined);
			}}
			onPointerDown={(event) => pointer(event, "down")}
			onPointerMove={(event) => pointer(event, "move")}
			onPointerUp={(event) => pointer(event, "up")}
			onWheel={(event) => {
				const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1;
				act({
					action: "scroll",
					...pointOf(event, viewport),
					dx: event.deltaX * lines,
					dy: event.deltaY * lines,
				});
			}}
			role="application"
			style={{ inlineSize: drawn.width, blockSize: drawn.height }}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: the page in the picture gets the keys from here.
			tabIndex={0}
		>
			<img alt="" draggable={false} src={`data:image/jpeg;base64,${frame}`} />
		</div>
	);
}
