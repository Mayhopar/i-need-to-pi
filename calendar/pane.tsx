// The app beside a chat: the calendar with the menu of everything planned, or the task or automation opened from them.
// Narrow, the calendar is above the menu; wide, the menu is at its left, as in `DesktopLayout.tsx` of the owner's
// Calendar app. What is hovered or focused on one side is lit on both.

import { AddThing } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type FocusEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import styles from "./calendar.module.css";
import { Calendar } from "./calendar.tsx";
import { useCalendarData, useNow } from "./data.tsx";
import type { Item } from "./items.ts";
import { Menu } from "./menu.tsx";
import { useNavigation } from "./navigation.ts";
import { OpenItem } from "./open.tsx";
import type { Open } from "./route.ts";
import { AutomationKind } from "./vendor/automation/contract.ts";

export function CalendarPane({ session, route }: SidePartProps<Open | undefined>) {
	const open = route.value;
	// Kept while something is open: its way back leads to the same days.
	const date = useState(() => new Date());
	return (
		<div className={`${styles.colors} ${styles.pane}`} data-calendar-pane="">
			{open === undefined ? (
				<Overview date={date} onOpen={route.go} session={session} />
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
	session,
	onOpen,
}: {
	readonly date: Parameters<typeof useNavigation>[1];
	readonly session: SidePartProps<unknown>["session"];
	readonly onOpen: (open: Open) => void;
}) {
	const data = useCalendarData();
	const now = useNow();
	const [making, setMaking] = useState(false);
	const { lit, ...hover } = useLit();
	const { keys, ...navigation } = useNavigation(hover.ref, date);
	return (
		<>
			<div className={styles.overview} {...hover} {...keys} tabIndex={-1}>
				<Calendar navigation={navigation} now={now} />
				<Menu
					data={data}
					lit={lit}
					now={now}
					onCreate={() => setMaking(true)}
					onDay={navigation.show}
					onOpen={(item) => onOpen(openOf(item))}
				/>
			</div>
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
		onFocus: (event: FocusEvent) => setFocused(shownBy(event.target)),
		onBlur: () => setFocused(undefined),
	};
}

function shownBy(target: EventTarget): (before: Shown | undefined) => Shown | undefined {
	const element = target instanceof Element ? target.closest("[data-calendar-item]") : null;
	const item = element?.getAttribute("data-calendar-item");
	return (before) => (element && item ? (before?.element === element ? before : { element, item }) : undefined);
}
