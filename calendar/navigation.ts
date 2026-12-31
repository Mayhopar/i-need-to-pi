// Which days the calendar shows, and what changes them: the view and its settings, kept in this browser, the shown day,
// and the keys. After `useCalendarNavigation.ts`, `useCalendarView.ts`, `useCalendarSettings.ts` and the keys of
// `TaskCalendar.tsx` of the owner's Calendar app, but that the first view goes by the pane's width, and the keys work
// inside the pane alone: the chat and other panes share the window.

import { bool, nullable, obj, oneOf } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sameDay } from "./dates.ts";
import { DAY_COUNT, DAY_COUNTS, daysOf, defaultView, step, type View, viewOfKey, withoutWeekends } from "./views.ts";

type Settings = {
	/** None until the person chooses one. */
	readonly view: View | null;
	/** How many days the view `days` shows. */
	readonly count: (typeof DAY_COUNTS)[number];
	readonly weekends: boolean;
	readonly weekNumbers: boolean;
};

/** How the person looks at the calendar, on this device. */
const Shown = plugin("local.calendar").pageSlot<Settings>("view", {
	initial: { view: null, count: DAY_COUNT, weekends: true, weekNumbers: false },
	stored: {
		version: 1,
		schema: obj({
			view: nullable(oneOf("day", "3day", "week", "days", "month")),
			count: oneOf(...DAY_COUNTS),
			weekends: bool(),
			weekNumbers: bool(),
		}),
	},
});

export type Navigation = Omit<Settings, "view"> & {
	readonly view: View;
	/** The shown day: every view is around it or from it, and changing the view keeps it. */
	readonly date: Date;
	/** The days with a column (in a month, a cell). */
	readonly days: readonly Date[];
	readonly choose: (view: View) => void;
	/** Shows `count` days from the shown one. */
	readonly chooseDays: (count: Settings["count"]) => void;
	readonly toggleWeekends: () => void;
	readonly toggleWeekNumbers: () => void;
	readonly shift: (by: 1 | -1 | 7 | -7) => void;
	readonly today: () => void;
	/** Shows `day`: by itself where the view leaves it out (a Saturday without weekends). */
	readonly show: (day: Date) => void;
	/** Shows `day` by itself. What was pressed for it goes away: the focus moves to the pane, for its keys. */
	readonly showAlone: (day: Date) => void;
};

/** The calendar in the pane `pane`, at the shown day `date`. */
export function useNavigation(
	pane: RefObject<HTMLElement | null>,
	[date, setDate]: readonly [Date, (next: Date | ((before: Date) => Date)) => void],
): Navigation & {
	/** For the pane's root: the keys pressed in it. */
	readonly keys: { readonly onKeyDown: (event: KeyboardEvent) => void };
} {
	const [settings, setSettings] = usePageSlot(Shown);
	const width = useWidth(pane);
	const view = settings.view ?? defaultView(width);
	const { count, weekends, weekNumbers } = settings;
	const days = useMemo(() => shownDays(view, date, count, weekends), [view, date, count, weekends]);

	// What had the focus when a key changed the days may have gone with them, and the focus with it: the keys go on working.
	const focused = useRef<Element>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: it goes away with the days or the view.
	useLayoutEffect(() => {
		if (focused.current?.isConnected === false && document.activeElement === document.body)
			pane.current?.focus({ preventScroll: true });
		focused.current = undefined;
	}, [days, view]);

	const change = (changes: Partial<Settings>) => setSettings((before) => ({ ...before, ...changes }));
	const choose = (view: View) => change({ view });
	const chooseDays = (count: Settings["count"]) => change({ view: "days", count });
	const toggleWeekends = () => setSettings((before) => ({ ...before, weekends: !before.weekends }));
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.defaultPrevented || isTyping(event.target)) return;
		focused.current = document.activeElement ?? undefined;
		if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "e") {
			event.preventDefault();
			toggleWeekends();
			return;
		}
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const chosen = viewOfKey(event.key);
		if (chosen === undefined) return;
		event.preventDefault();
		if (chosen.view === "days") chooseDays(chosen.count);
		else choose(chosen.view);
	};
	return {
		view,
		count,
		weekends,
		weekNumbers,
		date,
		days,
		choose,
		chooseDays,
		toggleWeekends,
		toggleWeekNumbers: () => setSettings((before) => ({ ...before, weekNumbers: !before.weekNumbers })),
		shift: (by) => setDate((before) => step(view, before, by)),
		today: () => setDate(new Date()),
		show: (day) => {
			setDate(day);
			if (!shownDays(view, day, count, weekends).some((shown) => sameDay(shown, day))) choose("day");
		},
		showAlone: (day) => {
			setDate(day);
			choose("day");
			pane.current?.focus({ preventScroll: true });
		},
		keys: { onKeyDown },
	};
}

function shownDays(view: View, date: Date, count: number, weekends: boolean): readonly Date[] {
	const days = daysOf(view, date, count);
	return weekends ? days : withoutWeekends(view, days);
}

/** Whether a key pressed in `target` is text. */
export function isTyping(target: EventTarget): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]') !== null)
	);
}

/** How wide `ref`'s element is, known before the first paint; one that is hidden keeps the width it had. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
	const [width, setWidth] = useState(0);
	useLayoutEffect(() => {
		const element = ref.current;
		if (element === null) return;
		const measure = () => setWidth((before) => element.getBoundingClientRect().width || before);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return width;
}
