// The line between the list and the calendar, and their handles. The line, dragged or moved with the arrow keys, says how
// much of the pane the list has, and at the edge folds it. A handle, the list's bar or the calendar's title, drags its panel
// to the other side. After the divider of `DesktopLayout.tsx` of the owner's Calendar app; what is chosen is kept in this
// browser.

import { bool, nullable, num, obj, oneOf } from "@earendil-works/pi-roam/v1";
import { plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject, useState } from "react";
import styles from "./calendar.module.css";
import type { Point } from "./drag.ts";
import { useFollowPress } from "./drag.tsx";
import { handleVerdict } from "./gesture.ts";
import { messages } from "./messages.ts";
import {
	type At,
	draggedTo,
	movedBy,
	type Panel,
	type Side,
	SPLIT,
	type Split,
	shareOf,
	sideOf,
	stepped,
} from "./split.ts";

const Kept = plugin("local.calendar").pageSlot<Split>("list", {
	initial: SPLIT,
	stored: {
		version: 1,
		schema: obj({
			width: num(),
			share: nullable(num()),
			folded: bool(),
			beside: oneOf("start", "end"),
			below: oneOf("start", "end"),
		}),
	},
});

/** What a panel's handle and the panel itself need to be dragged to the other side. */
type PanelProps = {
	readonly onHandle: (event: PointerEvent) => void;
	/** Dragged now: it goes with the pointer. */
	readonly carried: CSSProperties | undefined;
};

export type ListSplit = {
	readonly side: Side;
	readonly at: At;
	readonly folded: boolean;
	readonly toggle: () => void;
	/** Puts the list on the other side. */
	readonly swap: () => void;
	readonly panels: Readonly<Record<Panel, PanelProps>>;
	/** For the overview's root: what its stylesheets go by. */
	readonly root: {
		readonly style: CSSProperties;
		readonly "data-side": Side;
		readonly "data-at": At;
	};
	readonly line: LineProps;
};

type LineProps = {
	readonly side: Side;
	readonly percent: number;
	readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
	readonly onKeyDown: (event: KeyboardEvent) => void;
};

const PANELS = { list: "[data-calendar-menu]", calendar: "[data-calendar-grid]" } as const;
/** The key that moves the line towards the calendar, and the one towards the list, by where the list is. */
const KEYS = {
	beside: { start: ["ArrowRight", "ArrowLeft"], end: ["ArrowLeft", "ArrowRight"] },
	below: { start: ["ArrowDown", "ArrowUp"], end: ["ArrowUp", "ArrowDown"] },
} as const;

type Edges = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
const NOWHERE: Edges = { left: 0, right: 0, top: 0, bottom: 0 };

/** How the overview `root` is split, and what changes it. */
export function useSplit(root: RefObject<HTMLElement | null>, width: number): ListSplit {
	const [kept, keep] = usePageSlot(Kept);
	const [moving, setMoving] = useState<Split>();
	const [carried, setCarried] = useState<{ readonly panel: Panel; readonly by: number }>();
	const follow = useFollowPress();
	const side = sideOf(width);
	const split = moving ?? kept;

	const pane = (): Edges => root.current?.getBoundingClientRect() ?? NOWHERE;
	const roomOf = ({ left, right, top, bottom }: Edges) => (side === "beside" ? right - left : bottom - top);
	/** From the list's side of the pane to the near edge of what is there: how large the list is, with its edge there. */
	const sizeTo = (there: Edges) => {
		const { left, right, top, bottom } = pane();
		if (side === "beside") return kept.beside === "start" ? there.left - left : right - there.right;
		return kept.below === "start" ? there.top - top : bottom - there.bottom;
	};
	const sizeAt = ({ x, y }: Point) => sizeTo({ left: x, right: x, top: y, bottom: y });
	const toggle = () => keep((before) => ({ ...before, folded: !before.folded }));
	const swap = () => keep((before) => ({ ...before, [side]: before[side] === "start" ? "end" : "start" }));

	const onHandle = (panel: Panel) => (event: PointerEvent) => {
		const element = event.currentTarget.closest(PANELS[panel]);
		// Alone in the pane, the calendar has no other side.
		if (event.button !== 0 || kept.folded || element === null) return;
		const along = ({ x, y }: Point) => (side === "beside" ? x : y);
		const box = element.getBoundingClientRect();
		const room = roomOf(pane());
		const size = roomOf(box);
		const from = along({ x: box.left, y: box.top }) - along({ x: pane().left, y: pane().top });
		const taken = along({ x: event.clientX, y: event.clientY });
		const last = room - size;
		let to = kept;
		const carry = (at: Point) => {
			const travel = along(at) - taken;
			to = movedBy(kept, panel, travel, { side, list: panel === "list" ? size : last, room });
			// Drawn on its new side already, it goes on from there.
			const lies = to === kept ? from : from < last / 2 ? last : 0;
			setMoving(to);
			setCarried({ panel, by: Math.max(0, Math.min(from + travel, last)) - lies });
		};
		follow(event, {
			verdict: handleVerdict,
			cursor: "grabbing",
			onMove: carry,
			onDrop: (at) => {
				carry(at);
				if (to !== kept) keep(to);
			},
			onEnd: () => {
				setMoving(undefined);
				setCarried(undefined);
			},
		});
	};
	const panel = (name: Panel): PanelProps => ({
		onHandle: onHandle(name),
		carried:
			carried?.panel === name
				? { transform: side === "beside" ? `translateX(${carried.by}px)` : `translateY(${carried.by}px)` }
				: undefined,
	});

	return {
		side,
		at: split[side],
		folded: split.folded,
		toggle,
		swap,
		panels: { list: panel("list"), calendar: panel("calendar") },
		root: {
			// The cast: CSSProperties has no custom properties.
			style: {
				"--calendar-list-width": `${split.width}px`,
				...(split.share === null ? {} : { "--calendar-list-share": `${split.share * 100}%` }),
			} as CSSProperties,
			"data-side": side,
			"data-at": split[side],
		},
		line: {
			side,
			// Only for a reader; over or under the calendar it is the share itself.
			percent: shareOf(split, side, width),
			onPointerDown: (event) => {
				if (event.button !== 0) return;
				const taken = sizeAt({ x: event.clientX, y: event.clientY });
				const grab = sizeTo(event.currentTarget.getBoundingClientRect()) - taken;
				const to = (at: Point) => draggedTo(kept, side, sizeAt(at) + grab, roomOf(pane()));
				follow(event, {
					verdict: () => "arm",
					cursor: side === "beside" ? "col-resize" : "row-resize",
					onMove: (at) => {
						const next = to(at);
						setMoving((before) => (before && sameSplit(before, next) ? before : next));
					},
					onDrop: (at) => keep(to(at)),
					onEnd: () => setMoving(undefined),
				});
			},
			onKeyDown: (event) => {
				const [larger, smaller] = KEYS[side][kept[side]];
				if (event.key === "Enter") toggle();
				else if (event.key === larger) keep(stepped(kept, side, 1, roomOf(pane())));
				else if (event.key === smaller) keep(stepped(kept, side, -1, roomOf(pane())));
				else return;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}

const sameSplit = (a: Split, b: Split) => a.width === b.width && a.share === b.share && a.folded === b.folded;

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
