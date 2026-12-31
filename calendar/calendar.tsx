// The calendar beside the menu: its header, the heads of its days, and the days. After `TaskCalendar.tsx` of the
// owner's Calendar app.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import type { Marks } from "./block.tsx";
import styles from "./calendar.module.css";
import { ACCENT, NOW, useInk } from "./color.ts";
import { type Place, TimeGrid } from "./grid.tsx";
import { Header } from "./header.tsx";
import type { Item } from "./items.ts";
import { messages } from "./messages.ts";
import { Month } from "./month.tsx";
import type { Navigation } from "./navigation.ts";
import type { ListSplit } from "./split.tsx";
import { titleOf } from "./views.ts";
import { Weekdays } from "./weekdays.tsx";

/** The calendar as `navigation` says. */
export function Calendar({
	navigation,
	list,
	items,
	now,
	marks,
	place,
}: {
	readonly navigation: Navigation;
	readonly list: ListSplit;
	readonly items: readonly Item[];
	readonly now: number;
	readonly marks: Marks;
	readonly place: Place;
}) {
	const { t } = useMessages(messages);
	const { view, date, days, weekNumbers } = navigation;
	// Cast: the type of a style has no custom properties.
	const inks = { "--calendar-ink": useInk(ACCENT), "--calendar-now-ink": useInk(NOW) } as CSSProperties;
	return (
		<section
			aria-label={t("calendarOf", titleOf("day", date))}
			className={styles.calendar}
			data-calendar-grid=""
			data-carried={list.panels.calendar.carried === undefined ? undefined : ""}
			data-calendar-view={view}
			style={{ ...inks, ...list.panels.calendar.carried }}
		>
			<Header list={list} navigation={navigation} />
			{view === "month" ? (
				<Month
					date={date}
					days={days}
					items={items}
					marks={marks}
					onDay={navigation.showAlone}
					today={new Date(now)}
				/>
			) : (
				<>
					<Weekdays days={days} today={new Date(now)} weekNumbers={weekNumbers} />
					<TimeGrid days={days} items={items} marks={marks} now={now} place={place} />
				</>
			)}
		</section>
	);
}
