// The line between the list and the calendar: dragged, or moved with the arrow keys, it says how much of the pane the list
// has, and at the edge folds it. After the divider of `DesktopLayout.tsx` of the owner's Calendar app; here it also lies
// between the calendar and the list below it, and is kept in this browser.

import { bool, nullable, num, obj } from "@earendil-works/pi-roam/v1";
import { plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject, useRef, useState } from "react";
import styles from "./calendar.module.css";
import { messages } from "./messages.ts";
import { useWidth } from "./navigation.ts";
import { draggedTo, type Side, SPLIT, type Split, shareOf, sideOf, stepped } from "./split.ts";

const Kept = plugin("local.calendar").pageSlot<Split>("list", {
	initial: SPLIT,
	stored: { version: 1, schema: obj({ width: num(), share: nullable(num()), folded: bool() }) },
});

export type ListSplit = {
	readonly side: Side;
	readonly folded: boolean;
	readonly toggle: () => void;
	/** For the overview's root: the sizes its stylesheets go by. */
	readonly style: CSSProperties;
	readonly line: LineProps;
};

type LineProps = {
	readonly side: Side;
	readonly percent: number;
	readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	readonly onPointerMove: (event: PointerEvent) => void;
	readonly onPointerUp: () => void;
	readonly onPointerCancel: () => void;
	readonly onKeyDown: (event: KeyboardEvent) => void;
};

/** How the overview `root` is split, and what changes it. */
export function useSplit(root: RefObject<HTMLElement | null>): ListSplit {
	const [kept, keep] = usePageSlot(Kept);
	const [moving, setMoving] = useState<Split>();
	/**
	 * While the line is dragged: the pixels between where it was taken and the list's edge, and where it is now, which a
	 * release right after a move comes too soon to read from the state.
	 */
	const drag = useRef<{ readonly grab: number; to?: Split }>(undefined);
	const width = useWidth(root);
	const side = sideOf(width);
	const split = moving ?? kept;

	const room = () => {
		const { width = 0, height = 0 } = root.current?.getBoundingClientRect() ?? {};
		return side === "beside" ? width : height;
	};
	/** How large the list is with its edge at the pointer. */
	const sizeAt = ({ clientX, clientY }: PointerEvent) => {
		const { left = 0, bottom = 0 } = root.current?.getBoundingClientRect() ?? {};
		return side === "beside" ? clientX - left : bottom - clientY;
	};
	const letGo = () => {
		drag.current = undefined;
		setMoving(undefined);
	};
	const toggle = () => keep((before) => ({ ...before, folded: !before.folded }));

	// The percent only tells a reader where the line is: below, it is the share itself.
	const percent = shareOf(split, side, width);
	const style = {
		"--calendar-list-width": `${split.width}px`,
		...(split.share === null ? {} : { "--calendar-list-share": `${split.share * 100}%` }),
		// The cast: CSSProperties has no custom properties.
	} as CSSProperties;
	return {
		side,
		folded: split.folded,
		toggle,
		style,
		line: {
			side,
			percent,
			onPointerDown: (event) => {
				if (event.button !== 0) return;
				const line = event.currentTarget.getBoundingClientRect();
				const { left = 0, bottom = 0 } = root.current?.getBoundingClientRect() ?? {};
				drag.current = { grab: (side === "beside" ? line.left - left : bottom - line.bottom) - sizeAt(event) };
				event.currentTarget.setPointerCapture(event.pointerId);
			},
			onPointerMove: (event) => {
				if (drag.current === undefined) return;
				drag.current.to = draggedTo(kept, side, sizeAt(event) + drag.current.grab, room());
				setMoving(drag.current.to);
			},
			onPointerUp: () => {
				if (drag.current?.to !== undefined) keep(drag.current.to);
				letGo();
			},
			onPointerCancel: letGo,
			onKeyDown: (event) => {
				const larger = side === "beside" ? "ArrowRight" : "ArrowUp";
				const smaller = side === "beside" ? "ArrowLeft" : "ArrowDown";
				if (event.key === "Escape" && drag.current !== undefined) letGo();
				else if (event.key === "Enter") toggle();
				else if (event.key === larger) keep(stepped(kept, side, 1, room()));
				else if (event.key === smaller) keep(stepped(kept, side, -1, room()));
				else return;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}

/** The line itself. */
export function Divider({ side, percent, ...handlers }: LineProps) {
	const { t } = useMessages(messages);
	return (
		// biome-ignore lint/a11y/useSemanticElements: an <hr> takes neither the focus nor a value; this is ARIA's window splitter.
		<div
			aria-label={t("listSize")}
			aria-orientation={side === "beside" ? "vertical" : "horizontal"}
			aria-valuemax={100}
			aria-valuemin={0}
			aria-valuenow={percent}
			className={styles.divider}
			data-calendar-divider={side}
			role="separator"
			tabIndex={0}
			{...handlers}
		/>
	);
}
