// The blocks of the hour grid: a task's after `EventBlock.tsx` of the owner's Calendar app, an automation's after its
// `GoogleEventBlock.tsx`. And what every entry of the calendar shares: how it is marked, and what a press on it does.

import { type ReactNode, useRef } from "react";
import { Checkbox } from "./checkbox.tsx";
import { boxOf } from "./geometry.ts";
import styles from "./grid.module.css";
import { type Item, type Piece, type TaskItem, titleOf } from "./items.ts";
import { type Lane, laneStyle } from "./lanes.ts";

/** What the calendar's entries show besides themselves, and what is done with them. */
export type Marks = {
	/** The items hovered or focused, here or in the menu, by their keys. */
	readonly lit: ReadonlySet<string>;
	/** The selected item, by its key. */
	readonly selected: string | undefined;
	readonly onSelect: (item: Item) => void;
	readonly onOpen: (item: Item) => void;
	readonly onTick: (task: TaskItem) => void;
};

/** The attributes of an element that shows `item`. */
export function markedAs(item: Item, { lit, selected }: Marks) {
	return {
		"data-calendar-item": item.key,
		"data-calendar-selected": item.key === selected ? "" : undefined,
		"data-calendar-done": item.kind === "task" && item.done ? "" : undefined,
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
	lane,
	marks,
}: {
	readonly piece: Piece;
	readonly lane: Lane | undefined;
	readonly marks: Marks;
}) {
	const { item, at, computed, first } = piece;
	const box = boxOf(piece);
	const time = new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	return (
		<div
			{...markedAs(item, marks)}
			className={`${styles.block} ${item.kind === "task" ? styles.task : styles.automation}`}
			data-calendar-computed={computed ? "" : undefined}
			style={{ ...box, ...laneStyle(lane) }}
		>
			{item.kind === "task" ? (
				<Checkbox checked={item.done} onToggle={() => marks.onTick(item)} title={item.title} />
			) : null}
			<Press hint={`${titleOf(item)}, ${time}`} item={item} marks={marks}>
				<span className={styles.title}>{titleOf(item)}</span>
				{/* What goes on from the day before did not start here. */}
				{box.height > TIME_OVER && first ? <span className={styles.time}>{time}</span> : null}
			</Press>
		</div>
	);
}
