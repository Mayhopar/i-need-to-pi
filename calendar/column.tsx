// One day of the hour grid: its lines and its blocks, side by side where they overlap. After `DayColumn.tsx` of the
// owner's Calendar app.

import { useMemo } from "react";
import { Hours } from "./axis.tsx";
import { Block, type Marks } from "./block.tsx";
import { dayKey } from "./dates.ts";
import styles from "./grid.module.css";
import { type Item, piecesOn } from "./items.ts";
import { lanesOf } from "./lanes.ts";

export function Column({
	day,
	items,
	marks,
}: {
	readonly day: Date;
	readonly items: readonly Item[];
	readonly marks: Marks;
}) {
	const pieces = useMemo(() => piecesOn(day, items), [day, items]);
	const lanes = useMemo(() => lanesOf(pieces), [pieces]);
	return (
		<div className={styles.column} data-calendar-day={dayKey(day)}>
			<Hours />
			{pieces.map((piece) => (
				<Block key={piece.key} lane={lanes.get(piece.key)} marks={marks} piece={piece} />
			))}
		</div>
	);
}
