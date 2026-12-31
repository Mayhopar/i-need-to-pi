// One day of the hour grid: its lines and its blocks, side by side where they overlap. After `DayColumn.tsx` of the
// owner's Calendar app.

import { useMemo } from "react";
import { Hours } from "./axis.tsx";
import { Block, type Marks } from "./block.tsx";
import { dayKey } from "./dates.ts";
import styles from "./grid.module.css";
import { type Item, piecesOn } from "./items.ts";
import { lanesOf } from "./lanes.ts";
import { Preview } from "./preview.tsx";

export function Column({
	day,
	items,
	marks,
}: {
	readonly day: Date;
	readonly items: readonly Item[];
	readonly marks: Marks;
}) {
	const { dragging, resizing } = marks;
	const planned = useMemo(() => piecesOn(day, items), [day, items]);
	const lanes = useMemo(() => lanesOf(planned), [planned]);
	// Its neighbours keep their places until it is let go.
	const pieces = useMemo(
		() =>
			resizing === undefined
				? planned
				: [...planned.filter(({ item }) => item.key !== resizing.key), ...piecesOn(day, [resizing])],
		[planned, day, resizing],
	);
	const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
	return (
		<div className={styles.column} data-calendar-day={dayKey(day)}>
			<Hours />
			{dragging?.landing ? <Preview day={day} kind={dragging.item.kind} landing={dragging.landing} /> : null}
			{pieces.map((piece) => (
				<Block
					key={piece.key}
					lane={lanes.get(piece.key)}
					marks={marks}
					piece={piece}
					time={time.format(piece.at)}
				/>
			))}
		</div>
	);
}
