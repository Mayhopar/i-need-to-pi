// The app beside a chat: the calendar with the menu of everything planned, or the task or automation opened from them.
// Narrow, the calendar is above the menu; wide, the menu is at its left, as in `DesktopLayout.tsx` of the owner's
// Calendar app; either is dragged to the other side, the line between them too, and the menu folds (split.tsx). What is
// hovered or focused on one side is lit on both.

import { AddThing, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type FocusEvent,
	type KeyboardEvent,
	type PointerEvent,
	type RefObject,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { TaskId } from "../tasks/contract.ts";
import styles from "./calendar.module.css";
import { Calendar } from "./calendar.tsx";
import { type CalendarData, useCalendarData } from "./data.tsx";
import { useDrag } from "./drag.tsx";
import type { Drop } from "./drop.ts";
import { Follower } from "./ghost.tsx";
import type { Place } from "./grid.tsx";
import type { Item } from "./items.ts";
import { Menu } from "./menu.tsx";
import { isTyping, useNavigation } from "./navigation.ts";
import { useNow } from "./now.ts";
import { OpenItem } from "./open.tsx";
import { useResize } from "./resize.tsx";
import type { Open } from "./route.ts";
import { Divider, useSplit } from "./split.tsx";
import { AutomationKind } from "./vendor/automation/contract.ts";

export function CalendarPane({ session, route }: SidePartProps<Open | undefined>) {
	const open = route.value;
	// Kept while something is open: its way back leads to the same days and hours.
	const date = useState(() => new Date());
	const place: Place = useRef(undefined);
	return (
		<div className={`${styles.colors} ${styles.pane}`} data-calendar-pane="">
			{open === undefined ? (
				<Overview date={date} onOpen={route.go} place={place} session={session} />
			) : (
				<OpenItem
					key={open.kind === "task" ? open.task : open.thing}
					onBack={() => route.go(undefined)}
					onGone={() => route.replace(undefined)}
					open={open}
				/>
			)}
		</div>
	);
}

const NEW = { kind: AutomationKind.name } as const;

function Overview({
	date,
	place,
	session,
	onOpen,
}: {
	readonly date: Parameters<typeof useNavigation>[1];
	readonly place: Place;
	readonly session: SidePartProps<unknown>["session"];
	readonly onOpen: (open: Open) => void;
}) {
	const data = useCalendarData();
	const now = useNow();
	const [making, setMaking] = useState(false);
	const { lit, ...hover } = useLit();
	const { keys, ...navigation } = useNavigation(hover.ref, date);
	const split = useSplit(hover.ref);
	const open = (item: Item) => onOpen(openOf(item));
	const selection = useSelected(hover.ref, data, open);
	const { dragging, follower, press } = useDrag(hover.ref, data.items, (drop) => carryOut(drop, data));
	// Cast: a task's id is the board's own.
	const resize = useResize(({ id }, plan) => data.plan(id as TaskId, plan));
	const handlers = {
		...hover,
		onKeyDown: (event: KeyboardEvent) => {
			selection.onKeyDown(event);
			keys.onKeyDown(event);
		},
	};
	return (
		<>
			<div className={styles.overview} {...handlers} {...split.root} tabIndex={-1}>
				<Calendar
					items={data.items}
					list={split}
					marks={{
						lit,
						selected: selection.selected,
						onSelect: selection.select,
						onOpen: open,
						// Cast: a task's id is the board's own.
						onTick: ({ id }) => data.tick(id as TaskId),
						dragging,
						canMove: data.canMove,
						onPress: (event, item, grab) => press(event, item, "grid", grab),
						resizing: resize.resizing,
						onPressEdge: resize.press,
					}}
					navigation={navigation}
					now={now}
					place={place}
				/>
				<Divider {...split.line} />
				<Menu
					data={data}
					dragged={dragging?.item.key}
					lit={lit}
					now={now}
					onCreate={() => setMaking(true)}
					onDay={navigation.show}
					onOpen={open}
					onPress={(event, item) => {
						if (data.canMove(item)) press(event, item, "menu", 0);
					}}
					selected={selection.selected}
					split={split}
				/>
				{split.folded && data.error !== undefined ? (
					<div className={styles.refusal} data-calendar-error="">
						<ErrorLine text={data.error} />
					</div>
				) : null}
			</div>
			<Follower dragging={dragging} follower={follower} />
			{making ? (
				<AddThing
					onAdded={(added) => {
						setMaking(false);
						if (added.kind === "thing") onOpen({ kind: "automation", workspace: session, thing: added.thing });
					}}
					onClose={() => setMaking(false)}
					start={NEW}
					workspace={session}
				/>
			) : null}
		</>
	);
}

/** The address of `item`. The casts: an item's ids are the server's own, in a file that knows nothing of Pi. */
function openOf(item: Item): Open {
	return item.kind === "task"
		? { kind: "task", task: item.id as Extract<Open, { kind: "task" }>["task"] }
		: ({ kind: "automation", workspace: item.workspace, thing: item.id } as Open);
}

/** Does what a drop comes to. The casts: a task's id is the board's own. */
function carryOut(drop: Drop, data: CalendarData) {
	switch (drop.kind) {
		case "plan":
			data.plan(drop.task.id as TaskId, drop.plan);
			break;
		case "unplan":
			data.plan(drop.task.id as TaskId, null);
			break;
		case "next":
			data.reschedule(drop.automation, drop.next);
			break;
		case "refused":
			data.refuse(drop.why);
			break;
		case "nothing":
			break;
	}
}

/** What a press selects: a month's entries lead to their day instead. */
const ON_CALENDAR = '[data-calendar-grid]:not([data-calendar-view="month"]) [data-calendar-item]';

/**
 * The item selected on the calendar in `root`, by its key, and the keys for it: Escape lets go of it, Enter opens it,
 * Delete and Backspace take a task off the calendar. A press elsewhere lets go of it too. After `useCalendarSelection.ts`
 * and the keys of `TaskCalendar.tsx` of the owner's Calendar app, but that Delete deletes nothing.
 */
function useSelected(root: RefObject<HTMLElement | null>, data: CalendarData, open: (item: Item) => void) {
	const [selected, setSelected] = useState<string>();
	useEffect(() => {
		if (selected === undefined) return;
		const onClick = ({ target }: MouseEvent) => {
			if (!(target instanceof Element && target.closest(ON_CALENDAR))) setSelected(undefined);
		};
		document.addEventListener("click", onClick, true);
		return () => document.removeEventListener("click", onClick, true);
	}, [selected]);

	const onKeyDown = (event: KeyboardEvent) => {
		const item = data.items.find(({ key }) => key === selected);
		if (item === undefined || event.defaultPrevented || isTyping(event.target)) return;
		switch (event.key) {
			case "Escape":
				break;
			case "Enter":
				// A button with the focus has its own.
				if (event.target instanceof Element && event.target.closest("button")) return;
				open(item);
				break;
			case "Delete":
			case "Backspace":
				if (item.kind !== "task") return;
				// Cast: a task's id is the board's own.
				data.plan(item.id as TaskId, null);
				// The focus goes with the block: the keys go on working.
				root.current?.focus({ preventScroll: true });
				break;
			default:
				return;
		}
		event.preventDefault();
		setSelected(undefined);
	};
	return { selected, select: (item: Item) => setSelected(item.key), onKeyDown };
}

/** An element that shows an item, and that item's key. */
type Shown = { readonly element: Element; readonly item: string };

/**
 * The keys of the items hovered and focused, by whichever element of the overview shows them (`data-calendar-item`),
 * and the handlers its root listens with.
 */
function useLit() {
	const root = useRef<HTMLDivElement>(null);
	const [hovered, setHovered] = useState<Shown>();
	const [focused, setFocused] = useState<Shown>();
	/**
	 * While the mouse goes down: the focus it gives is no sign that the person looks there with the keyboard. A finger's
	 * tap gives it with the `mousedown` that follows when it is lifted, long after its `pointerdown`.
	 */
	const pressing = useRef(false);

	// An element that goes away under the pointer or with the focus in it says neither that it was left nor blurred.
	useEffect(() => {
		if (root.current === null || (hovered === undefined && focused === undefined)) return;
		const forget = () => {
			if (hovered?.element.isConnected === false) setHovered(undefined);
			if (focused?.element.isConnected === false) setFocused(undefined);
		};
		forget();
		const observer = new MutationObserver(forget);
		observer.observe(root.current, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [hovered, focused]);

	const lit: ReadonlySet<string> = useMemo(
		() => new Set([hovered, focused].flatMap((shown) => (shown ? [shown.item] : []))),
		[hovered, focused],
	);
	return {
		lit,
		ref: root,
		onPointerOver: (event: PointerEvent) => setHovered(shownBy(event.target)),
		onPointerLeave: () => setHovered(undefined),
		onMouseDownCapture: () => {
			pressing.current = true;
			setTimeout(() => {
				pressing.current = false;
			});
		},
		onFocus: (event: FocusEvent) => setFocused(pressing.current ? undefined : shownBy(event.target)),
		onBlur: () => setFocused(undefined),
	};
}

function shownBy(target: EventTarget): (before: Shown | undefined) => Shown | undefined {
	const element = target instanceof Element ? target.closest("[data-calendar-item]") : null;
	const item = element?.getAttribute("data-calendar-item");
	return (before) => (element && item ? (before?.element === element ? before : { element, item }) : undefined);
}
