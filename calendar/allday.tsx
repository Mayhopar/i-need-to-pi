// The strip over the hour grid: one chip a day for an automation that runs too often to be drawn run by run. After
// `AllDayRow.tsx` of the owner's Calendar app; there only when it has something, and over the grid's top edge, so that it
// never moves the columns.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type Ref, useMemo } from "react";
import { type Marks, markedAs, Press } from "./block.tsx";
import { dayKey } from "./dates.ts";
import styles from "./grid.module.css";
import { frequentOn, type Item } from "./items.ts";
import { messages } from "./messages.ts";
import { everyWords } from "./status.ts";

export function AllDay({
	days,
	items,
	marks,
	ref,
}: {
	readonly days: readonly Date[];
	readonly items: readonly Item[];
	readonly marks: Marks;
	readonly ref: Ref<HTMLDivElement>;
}) {
	const { t } = useMessages(messages);
	const cells = useMemo(
		() => days.map((day) => ({ key: dayKey(day), frequent: frequentOn(day, items) })),
		[days, items],
	);
	if (cells.every(({ frequent }) => frequent.length === 0)) return null;
	return (
		<div className={styles.strip} ref={ref}>
			<div className={styles.allDay}>{t("allDay")}</div>
			{cells.map(({ key, frequent }) => (
				<div className={styles.cell} key={key}>
					{frequent.map((item) => (
						<div
							{...markedAs(item, marks, true)}
							className={`${styles.chip} ${styles.automation}`}
							data-calendar-frequent=""
							key={item.key}
						>
							<Press hint={`${item.name}, ${everyWords(item.every ?? 0)}`} item={item} marks={marks}>
								<span className={styles.words}>
									<span className={styles.title}>{item.name}</span>
								</span>
							</Press>
						</div>
					))}
				</div>
			))}
		</div>
	);
}
