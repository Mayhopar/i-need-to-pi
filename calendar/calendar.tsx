// The calendar beside the menu. After `TaskCalendar.tsx` of the owner's Calendar app.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./calendar.module.css";
import { messages } from "./messages.ts";
import { titleOf } from "./views.ts";

/** The calendar at `date`: an empty region so far, which says the day it is at. */
export function Calendar({ date }: { readonly date: Date }) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={t("calendarOf", titleOf("day", date))} className={styles.calendar} data-calendar-grid="" />
	);
}
