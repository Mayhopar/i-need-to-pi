// The heads of the days shown, over their columns, with the week's number at their left when it is on. After
// `WeekdayHeaders.tsx` of the owner's Calendar app, without the weather.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useInk } from "./data.tsx";
import { dayKey, isoWeek, sameDay } from "./dates.ts";
import styles from "./header.module.css";
import { messages } from "./messages.ts";

/** What `--calendar-now` is (calendar.module.css). */
const NOW = "var(--semantic-color-background-fill-primary-negative)";

export function Weekdays({
	days,
	today,
	weekNumbers,
}: {
	readonly days: readonly Date[];
	readonly today: Date;
	readonly weekNumbers: boolean;
}) {
	const { t } = useMessages(messages);
	const ink = useInk(NOW);
	const [first] = days;
	return (
		<div className={styles.heads}>
			<div className={styles.gutter}>
				{weekNumbers && first ? (
					<span title={t("weekNumber", isoWeek(first))}>{t("weekShort", isoWeek(first))}</span>
				) : null}
			</div>
			{days.map((day) => {
				const key = dayKey(day);
				const isToday = sameDay(day, today);
				return (
					<div
						aria-current={isToday ? "date" : undefined}
						className={styles.head}
						data-calendar-head={key}
						key={key}
					>
						<div className={styles.weekday}>{day.toLocaleDateString(undefined, { weekday: "short" })}</div>
						<div className={styles.date}>
							{isToday ? (
								<span className={styles.today} style={{ color: ink }}>
									{day.getDate()}
								</span>
							) : (
								day.getDate()
							)}
						</div>
					</div>
				);
			})}
		</div>
	);
}
