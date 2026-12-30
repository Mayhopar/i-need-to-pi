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
import type { BrowserState, Command, Point, Viewport } from "./protocol.ts";
import { drawnSize } from "./rules.ts";

/** What is free around a page of a fixed size. */
const EDGE = 12;

/** The room between the toolbar and the foot. Measured in every state, so the first page already has its size. */
export function Stage({
	measured,
	note,
	children,
}: {
	readonly measured: (size: Viewport) => void;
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
		<div className={styles.stage} ref={stage}>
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
	act,
}: {
	readonly state: BrowserState;
	readonly room: Viewport;
	/** A press says what is there and doesn't reach the page. */
	readonly inspecting: boolean;
	readonly act: (command: Command) => void;
}) {
	const { t } = useMessages(messages);
	const { viewport, frame, fitPane, control } = state;
	const pressed = useRef(false);
	const near = Math.abs(viewport.width - room.width) <= 1 && Math.abs(viewport.height - room.height) <= 1;
	const drawn = fitPane && near ? room : drawnSize(viewport, room, fitPane ? 0 : EDGE);

	function pointer(event: PointerEvent<HTMLDivElement>, phase: "down" | "move" | "up") {
		// Moving over the page is no use of it, so it takes nothing from Pi.
		if (phase !== "down" && !pressed.current && !(phase === "move" && control === "human" && !inspecting)) return;
		const at = pointOf(event, viewport);
		if (phase === "down") {
			event.currentTarget.focus({ preventScroll: true });
			event.currentTarget.setPointerCapture(event.pointerId);
			pressed.current = true;
		}
		if (phase === "up") pressed.current = false;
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
			data-inspecting={inspecting ? "" : undefined}
			onContextMenu={(event) => event.preventDefault()}
			onKeyDown={(event) => {
				if (inspecting) return;
				if (event.key === "Escape") event.currentTarget.blur();
				const command = keyCommand(event);
				if (command === undefined) return;
				event.preventDefault();
				event.stopPropagation();
				act(command);
			}}
			onPaste={(event) => {
				if (inspecting) return;
				event.preventDefault();
				act({ action: "type", text: event.clipboardData.getData("text/plain") });
			}}
			onPointerCancel={(event) => {
				if (inspecting) pressed.current = false;
				else pointer(event, "up");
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
