// The blocks of the hour grid: a task's after `EventBlock.tsx` of the owner's Calendar app, an automation's after its
// `GoogleEventBlock.tsx`. And what every entry of the calendar shares: how it is marked, and what a press on it does.

import { type PointerEvent, type ReactNode, useRef } from "react";
import { Checkbox } from "./checkbox.tsx";
import { minutesIn } from "./drag.ts";
import type { Dragging } from "./drag.tsx";
import { grabOf } from "./drop.ts";
import { boxOf } from "./geometry.ts";
import styles from "./grid.module.css";
import { type Item, type Piece, type TaskItem, titleOf } from "./items.ts";
import { type Lane, laneStyle } from "./lanes.ts";
import type { Resizing } from "./resize.tsx";

/** What the calendar's entries show besides themselves, and what is done with them. */
export type Marks = {
	/** The items hovered or focused, here or in the menu, by their keys. */
	readonly lit: ReadonlySet<string>;
	/** The selected item, by its key. */
	readonly selected: string | undefined;
	readonly onSelect: (item: Item) => void;
	readonly onOpen: (item: Item) => void;
	readonly onTick: (task: TaskItem) => void;
	/** What is dragged now, and where it would land. */
	readonly dragging: Dragging | undefined;
	/** Whether an item can be dragged at all; of an automation, only its next run. */
	readonly canMove: (item: Item) => boolean;
	/** What shows `item` was pressed: it may become a drag. `grab`: how many minutes under its start. */
	readonly onPress: (event: PointerEvent, item: Item, grab: number) => void;
	/** The task whose edge is dragged, as long as it would be. */
	readonly resizing: Resizing | undefined;
	readonly onPressEdge: (event: PointerEvent, piece: Piece, edge: "start" | "end") => void;
};

/** The attributes of an element that shows `item`; `computed`: it stands for more than what a drag moves. */
export function markedAs(
	item: Item,
	{ lit, selected, dragging }: Pick<Marks, "lit" | "selected" | "dragging">,
	computed = false,
) {
	return {
		"data-calendar-item": item.key,
		"data-calendar-selected": item.key === selected ? "" : undefined,
		"data-calendar-done": item.kind === "task" && item.done ? "" : undefined,
		"data-calendar-dragged": !computed && dragging?.item.key === item.key ? "" : undefined,
		"data-lit": lit.has(item.key) ? "" : undefined,
	};
}

/**
 * The words of an entry, pressed anywhere on it: a press selects, a double press or Enter opens, and so does a tap of a
 * finger, which can't hover to see what it would select.
 */
export function Press({
	item,
	marks,
	hint,
	children,
}: {
	readonly item: Item;
	readonly marks: Marks;
	/** All of its words: a block is often too narrow for them. */
	readonly hint: string;
	readonly children: ReactNode;
}) {
	const pointer = useRef("mouse");
	return (
		<button
			aria-pressed={item.key === marks.selected}
			className={styles.press}
			onClick={() => (pointer.current === "touch" ? marks.onOpen : marks.onSelect)(item)}
			onDoubleClick={() => marks.onOpen(item)}
			onKeyDown={(event) => {
				pointer.current = "mouse";
				if (event.key !== "Enter") return;
				event.preventDefault();
				marks.onOpen(item);
			}}
			onPointerDown={(event) => {
				pointer.current = event.pointerType;
			}}
			title={hint}
			type="button"
		>
			{children}
		</button>
	);
}

/** The least height, in pixels, of a block that says its time too. */
const TIME_OVER = 28;

export function Block({
	piece,
	time,
	lane,
	marks,
}: {
	readonly piece: Piece;
	/** When it starts, in words. */
	readonly time: string;
	readonly lane: Lane | undefined;
	readonly marks: Marks;
}) {
	const { item, at, day, computed, first, last } = piece;
	const box = boxOf(piece);
	return (
		<div
			{...markedAs(item, marks, computed)}
			className={`${styles.block} ${item.kind === "task" ? styles.task : styles.automation}`}
			data-calendar-computed={computed ? "" : undefined}
			onPointerDown={(event) => {
				const column = event.currentTarget.parentElement;
				if (computed || column === null) return;
				marks.onPress(event, item, grabOf(at, day, minutesIn(column, event.clientY)));
			}}
			style={{ ...box, ...laneStyle(lane) }}
		>
			{item.kind === "task" ? (
				<Checkbox checked={item.done} onToggle={() => marks.onTick(item)} title={item.title} />
			) : null}
			<Press hint={`${titleOf(item)}, ${time}`} item={item} marks={marks}>
				<span className={styles.words}>
					<span className={styles.title}>{titleOf(item)}</span>
					{/* What goes on from the day before did not start here. */}
					{box.height > TIME_OVER && first ? <span className={styles.time}>{time}</span> : null}
				</span>
				{item.kind === "task" && first ? <Edge edge="start" marks={marks} piece={piece} /> : null}
				{item.kind === "task" && last ? <Edge edge="end" marks={marks} piece={piece} /> : null}
			</Press>
		</div>
	);
}

/** An edge of a planned task, to drag. It lies in what is pressed: a press on it that goes nowhere is one on the block. */
function Edge({
	edge,
	marks,
	piece,
}: {
	readonly edge: "start" | "end";
	readonly marks: Marks;
	readonly piece: Piece;
}) {
	return (
		<span
			className={styles.edge}
			data-calendar-resize={edge}
			onPointerDown={(event) => marks.onPressEdge(event, piece, edge)}
		/>
	);
}
