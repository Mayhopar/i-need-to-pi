// A month: six weeks of days, each with up to three of its entries and how many more there are. A press anywhere on a day
// shows that day. After `MonthGrid.tsx` and `calendarBuckets.ts` of the owner's Calendar app.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type Marks, markedAs } from "./block.tsx";
import { NOW, useInk } from "./color.ts";
import { dayKey, sameDay, sameMonth, wallMinutes } from "./dates.ts";
import { grabOf } from "./drop.ts";
import grid from "./grid.module.css";
import { type Entry, entriesOn, type Item, titleOf } from "./items.ts";
import { messages } from "./messages.ts";
import styles from "./month.module.css";

const WEEKS = 6;
/** The most entries a day shows. */
const SHOWN = 3;

export function Month({
	days,
	date,
	today,
	items,
	marks,
	onDay,
}: {
	/** Six weeks from a Monday, with their weekends or without. */
	readonly days: readonly Date[];
	/** The shown day: the days of the other months are muted. */
	readonly date: Date;
	readonly today: Date;
	readonly items: readonly Item[];
	readonly marks: Marks;
	/** A day was pressed. */
	readonly onDay: (day: Date) => void;
}) {
	const { t } = useMessages(messages);
	const ink = useInk(NOW);
	const cells = useMemo(() => days.map((day) => ({ day, entries: entriesOn(day, items) })), [days, items]);
	const columns = days.length / WEEKS;
	return (
		<div className={styles.month} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
			{days.slice(0, columns).map((day) => (
				<div className={styles.weekday} key={day.getDay()}>
					{day.toLocaleDateString(undefined, { weekday: "short" })}
				</div>
			))}
			{cells.map(({ day, entries }) => {
				const isToday = sameDay(day, today);
				const hidden = entries.slice(SHOWN);
				const dropped = marks.dragging?.day !== undefined && sameDay(marks.dragging.day, day);
				const name = day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
				return (
					<button
						aria-current={isToday ? "date" : undefined}
						aria-label={[name, ...entries.map(({ item }) => titleOf(item))].join(", ")}
						className={styles.day}
						data-calendar-day={dayKey(day)}
						data-calendar-ghost={dropped ? "" : undefined}
						key={dayKey(day)}
						onClick={() => onDay(day)}
						type="button"
					>
						<span
							className={`${styles.date} ${isToday ? styles.today : sameMonth(day, date) ? "" : styles.other}`}
							style={isToday ? { color: `rgba(${ink}, 0.95)` } : undefined}
						>
							{day.getDate()}
						</span>
						{entries.slice(0, SHOWN).map((entry) => (
							<Chip day={day} entry={entry} key={entry.item.key} marks={marks} />
						))}
						{hidden.length === 0 ? null : (
							<span
								className={styles.more}
								data-lit={hidden.some(({ item }) => marks.lit.has(item.key)) ? "" : undefined}
							>
								{t("moreItems", hidden.length)}
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}

function Chip({ day, entry, marks }: { readonly day: Date; readonly entry: Entry; readonly marks: Marks }) {
	const { item, computed, frequent } = entry;
	const movable = !computed && marks.canMove(item);
	return (
		<span
			{...markedAs(item, marks)}
			className={`${styles.chip} ${item.kind === "task" ? styles.task : grid.automation} ${movable ? styles.movable : ""}`}
			data-calendar-computed={computed && !frequent ? "" : undefined}
			data-calendar-dragged={!computed && marks.dragging?.item.key === item.key ? "" : undefined}
			data-calendar-frequent={frequent ? "" : undefined}
			onPointerDown={(event) => {
				if (!movable) return;
				const start = item.kind === "task" ? item.plan?.start : item.nextAt;
				if (start !== undefined) marks.onPress(event, item, grabOf(start, day, wallMinutes(start)));
			}}
		>
			{titleOf(item)}
		</span>
	);
}
