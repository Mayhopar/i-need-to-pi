// The calendar's header: the list's button, the title, the view button with its menu, Today and the arrows. After
// `CalendarHeader.tsx` of the owner's Calendar app, but that a month has no week arrows and its single ones go a month,
// and that his has no list to fold and its title is no handle.

import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, type ReactNode, useRef, useState } from "react";
import colors from "./calendar.module.css";
import styles from "./header.module.css";
import {
	CheckIcon,
	ChevronIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChevronsLeftIcon,
	ChevronsRightIcon,
	PanelBottomIcon,
	PanelLeftIcon,
	PanelRightIcon,
	PanelTopIcon,
} from "./icons.tsx";
import { messages } from "./messages.ts";
import type { Navigation } from "./navigation.ts";
import type { ListSplit } from "./split.tsx";
import { DAY_COUNTS, titleOf } from "./views.ts";

export function Header({
	navigation,
	list,
}: {
	readonly navigation: Navigation;
	readonly list: Pick<ListSplit, "side" | "at" | "folded" | "toggle" | "panels">;
}) {
	const { t } = useMessages(messages);
	const { view, date, shift, today } = navigation;
	const month = view === "month";
	const title = titleOf(view, date);
	const ListIcon = LIST_ICONS[list.side][list.at];
	return (
		<header className={styles.header}>
			<button
				aria-expanded={!list.folded}
				aria-label={t(list.folded ? "showList" : "hideList")}
				className={styles.arrow}
				data-at={list.side === "beside" ? list.at : undefined}
				data-calendar-list=""
				onClick={list.toggle}
				title={t(list.folded ? "showList" : "hideList")}
				type="button"
			>
				<ListIcon />
			</button>
			<h2
				className={styles.title}
				data-calendar-title=""
				data-handle={list.folded ? undefined : ""}
				onPointerDown={list.panels.calendar.onHandle}
				title={title}
			>
				{title}
			</h2>
			<div className={styles.controls}>
				<ViewSwitcher navigation={navigation} />
				<button className={styles.button} data-calendar-today="" onClick={today} type="button">
					{t("today")}
				</button>
				{month ? null : (
					<button
						aria-label={t("previousWeek")}
						className={styles.arrow}
						data-calendar-previous-week=""
						data-week=""
						onClick={() => shift(-7)}
						type="button"
					>
						<ChevronsLeftIcon />
					</button>
				)}
				<button
					aria-label={t(month ? "previousMonth" : "previousDay")}
					className={styles.arrow}
					data-calendar-previous=""
					onClick={() => shift(-1)}
					type="button"
				>
					<ChevronLeftIcon />
				</button>
				<button
					aria-label={t(month ? "nextMonth" : "nextDay")}
					className={styles.arrow}
					data-calendar-next=""
					onClick={() => shift(1)}
					type="button"
				>
					<ChevronRightIcon />
				</button>
				{month ? null : (
					<button
						aria-label={t("nextWeek")}
						className={styles.arrow}
						data-calendar-next-week=""
						data-week=""
						onClick={() => shift(7)}
						type="button"
					>
						<ChevronsRightIcon />
					</button>
				)}
			</div>
		</header>
	);
}

/** The list's button shows where the list is. */
const LIST_ICONS = {
	beside: { start: PanelLeftIcon, end: PanelRightIcon },
	below: { start: PanelTopIcon, end: PanelBottomIcon },
} as const;

/** The views with a row of their own, and the keys that choose them. */
const VIEWS = [
	{ view: "day", hint: "dayKeys" },
	{ view: "3day", hint: undefined },
	{ view: "week", hint: "weekKeys" },
	{ view: "month", hint: "monthKeys" },
] as const;

/** What the menu and one beside it take, with the gap between them and to the window's edge. */
const ROOM_BESIDE = 208 + 4 + 160 + 8;

/**
 * "Week ▾" and the menu it opens. Its two submenus open beside it at the left, as his do; where the window has no room
 * there (a phone), they open under their rows.
 */
function ViewSwitcher({ navigation }: { readonly navigation: Navigation }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const trigger = useRef<HTMLButtonElement>(null);
	const [beside, setBeside] = useState(true);
	const [sub, setSub] = useState<"days" | "settings">();
	const { view, count, choose, chooseDays, weekends, weekNumbers } = navigation;
	const close = () => popup.onOpenChange(false);

	const submenu = (name: "days" | "settings", label: string, row: { active?: boolean }, children: ReactNode) => (
		<div
			className={styles.parent}
			// A finger's press comes as an enter too, right before its click.
			onPointerEnter={(event: PointerEvent) => {
				if (beside && event.pointerType === "mouse") setSub(name);
			}}
		>
			<Row
				{...row}
				expanded={sub === name}
				label={label}
				onClick={() => setSub(sub === name && !beside ? undefined : name)}
				{...(name === "days" ? { "data-calendar-switch": "days" } : {})}
			/>
			{sub === name ? (
				<fieldset aria-label={label} className={styles.submenu} data-beside={beside ? "" : undefined}>
					{children}
				</fieldset>
			) : null}
		</div>
	);

	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				className={styles.button}
				data-calendar-switcher=""
				onClick={() => {
					setSub(undefined);
					setBeside((trigger.current?.getBoundingClientRect().right ?? 0) >= ROOM_BESIDE);
				}}
				ref={trigger}
			>
				{view === "days" ? t("daysView", count) : t(view)}
				<span className={styles.chevron}>
					<ChevronIcon stroke={2} />
				</span>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" className={styles.positioner} sideOffset={4}>
					<Popover.Popup
						aria-label={t("view")}
						className={`${colors.colors} ${styles.menu}`}
						data-beside={beside ? "" : undefined}
					>
						{VIEWS.map((row) => (
							<Row
								active={row.view === view}
								data-calendar-switch={row.view}
								hint={row.hint && t(row.hint)}
								key={row.view}
								label={t(row.view)}
								onClick={() => {
									choose(row.view);
									close();
								}}
								onPointerEnter={() => {
									if (beside) setSub(undefined);
								}}
							/>
						))}
						<hr className={styles.line} />
						{submenu(
							"days",
							t("numberOfDays"),
							{ active: view === "days" },
							DAY_COUNTS.map((days) => (
								<Row
									active={view === "days" && count === days}
									data-calendar-days={days}
									hint={String(days)}
									key={days}
									label={t("days", days)}
									onClick={() => {
										chooseDays(days);
										close();
									}}
								/>
							)),
						)}
						{submenu(
							"settings",
							t("viewSettings"),
							{},
							// The menu stays open: both can be changed in one visit.
							<>
								<Row
									active={weekends}
									data-calendar-weekends=""
									hint={APPLE ? "⇧⌘E" : "Ctrl+Shift+E"}
									label={t("weekends")}
									onClick={navigation.toggleWeekends}
								/>
								<Row
									active={weekNumbers}
									data-calendar-week-numbers=""
									label={t("weekNumbers")}
									onClick={navigation.toggleWeekNumbers}
								/>
							</>,
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

const APPLE = /mac|iphone|ipad/i.test(navigator.platform);

type RowProps = {
	readonly label: string;
	/** Ticked: the chosen one of several, or a setting that is on. */
	readonly active?: boolean;
	/** The key that does the same. */
	readonly hint?: string | undefined;
	/** Whether the submenu it opens is open; none: it opens none. */
	readonly expanded?: boolean;
	readonly onClick: () => void;
	readonly onPointerEnter?: () => void;
	readonly [data: `data-calendar-${string}`]: string | number;
};

/** One row of the menu: the tick at the left, the label, the key or the submenu's arrow at the right. */
function Row({ label, active, hint, expanded, ...button }: RowProps) {
	return (
		<button
			aria-expanded={expanded}
			aria-pressed={expanded === undefined ? active : undefined}
			className={styles.row}
			data-active={active ? "" : undefined}
			type="button"
			{...button}
		>
			<span className={styles.tick}>{active ? <CheckIcon /> : null}</span>
			<span className={styles.label}>{label}</span>
			{expanded === undefined ? (
				hint && <span className={styles.hint}>{hint}</span>
			) : (
				<span className={styles.chevron}>
					<ChevronRightIcon />
				</span>
			)}
		</button>
	);
}
