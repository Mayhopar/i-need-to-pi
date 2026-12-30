// The calendar beside the menu: its header, the heads of its days, and the days. After `TaskCalendar.tsx` of the
// owner's Calendar app.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./calendar.module.css";
import { Header } from "./header.tsx";
import { messages } from "./messages.ts";
import type { Navigation } from "./navigation.ts";
import { titleOf } from "./views.ts";
import { Weekdays } from "./weekdays.tsx";

/** The calendar as `navigation` says; the days themselves are empty so far. */
export function Calendar({ navigation, now }: { readonly navigation: Navigation; readonly now: number }) {
	const { t } = useMessages(messages);
	const { view, date, days, weekNumbers } = navigation;
	return (
		<section
			aria-label={t("calendarOf", titleOf("day", date))}
			className={styles.calendar}
			data-calendar-grid=""
			data-calendar-view={view}
		>
			<Header navigation={navigation} />
			{view === "month" ? null : <Weekdays days={days} today={new Date(now)} weekNumbers={weekNumbers} />}
		</section>
	);
}
