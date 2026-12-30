// The days by the hour: the axis, a column for each day, the current time over them, and the strip on their top edge.
// After `TimeGrid.tsx` and `useElementHeight.ts` of the owner's Calendar app.

import {
	type CSSProperties,
	type RefObject,
	useCallback,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { AllDay } from "./allday.tsx";
import { Axis } from "./axis.tsx";
import type { Marks } from "./block.tsx";
import { ACCENT, useInk } from "./color.ts";
import { Column } from "./column.tsx";
import { dayKey, sameDay } from "./dates.ts";
import styles from "./grid.module.css";
import type { Item } from "./items.ts";
import { NowLine } from "./nowline.tsx";

/** How far down the person scrolled the grid; none until they do. */
export type Place = RefObject<number | undefined>;

export function TimeGrid({
	days,
	items,
	now,
	marks,
	place,
}: {
	readonly days: readonly Date[];
	readonly items: readonly Item[];
	readonly now: number;
	readonly marks: Marks;
	readonly place: Place;
}) {
	const [strip, stripHeight] = useElementHeight();
	const showNow = days.some((day) => sameDay(day, new Date(now)));
	const { area, line, onScroll } = useCentred(place, showNow, stripHeight);
	// Cast: the type of a style has no custom properties.
	const ink = { "--calendar-ink": useInk(ACCENT) } as CSSProperties;
	return (
		<div className={styles.grid} style={ink}>
			<AllDay days={days} items={items} marks={marks} ref={strip} />
			{/* What the focus scrolls to stops under the strip. */}
			<div className={styles.area} onScroll={onScroll} ref={area} style={{ scrollPaddingBlockStart: stripHeight }}>
				<div className={styles.days} style={{ marginBlockStart: stripHeight }}>
					<Axis />
					{days.map((day) => (
						<Column day={day} items={items} key={dayKey(day)} marks={marks} />
					))}
					{showNow ? <NowLine now={now} ref={line} /> : null}
				</div>
			</div>
		</div>
	);
}

/**
 * Opens the grid with the current time in its middle, or where the person left it. It stays in the middle while the room
 * around it settles (the menu and the strip come after it), until the person scrolls.
 */
function useCentred(place: Place, showNow: boolean, stripHeight: number) {
	const area = useRef<HTMLDivElement>(null);
	const line = useRef<HTMLDivElement>(null);
	/** Where this put it: any other place is the person's. */
	const put = useRef(0);
	const centre = useEffectEvent(() => {
		if (area.current === null || line.current === null || place.current !== undefined) return;
		const [room, at] = [area.current.getBoundingClientRect(), line.current.getBoundingClientRect()];
		if (room.height === 0) return;
		area.current.scrollTop += at.top + at.height / 2 - (room.top + room.height / 2);
		put.current = area.current.scrollTop;
	});
	useLayoutEffect(() => {
		if (area.current === null) return;
		if (place.current !== undefined) area.current.scrollTop = place.current;
		const observer = new ResizeObserver(() => centre());
		observer.observe(area.current);
		return () => observer.disconnect();
	}, [place]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the line comes with `showNow`, and the strip moves it.
	useLayoutEffect(() => centre(), [showNow, stripHeight]);
	return {
		area,
		line,
		onScroll: () => {
			if (area.current === null) return;
			const { scrollTop, scrollHeight, clientHeight } = area.current;
			// Grown, the grid itself moves up to where its content ends.
			put.current = Math.min(put.current, scrollHeight - clientHeight);
			if (Math.abs(scrollTop - put.current) > 1) place.current = scrollTop;
		},
	};
}

/** A ref for an element that comes and goes, and its height; 0 while it is not there. */
function useElementHeight(): readonly [(element: HTMLElement | null) => void, number] {
	const [height, setHeight] = useState(0);
	const observer = useRef<ResizeObserver>(undefined);
	const ref = useCallback((element: HTMLElement | null) => {
		observer.current?.disconnect();
		setHeight(element?.offsetHeight ?? 0);
		if (element === null) return;
		observer.current = new ResizeObserver(() => setHeight(element.offsetHeight));
		observer.current.observe(element);
	}, []);
	return [ref, height];
}
