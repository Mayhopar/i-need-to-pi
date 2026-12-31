// The menu of everything planned: tasks and automations by day, then the tasks without a date, then the automations
// that wait for nothing. Its groups and rows are those of `GroupSection.tsx` and `TaskLine.tsx` of the owner's Calendar
// app, with the kind's icon where his has a checkbox.

import { IconButton } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, type ReactNode, useMemo, useState } from "react";
import type { TaskId } from "../tasks/contract.ts";
import type { CalendarData, Source } from "./data.tsx";
import { addDays, dayKey, sameDay } from "./dates.ts";
import { AutomationIcon, ChevronIcon, GripIcon, PlusIcon, TaskIcon, UnplanIcon } from "./icons.tsx";
import { type AutomationItem, type Item, menuOf, titleOf } from "./items.ts";
import styles from "./menu.module.css";
import { messages } from "./messages.ts";
import type { ListSplit } from "./split.tsx";
import { everyWords, statusOf } from "./status.ts";

type MenuProps = {
	readonly data: CalendarData;
	/** The items hovered or focused, here or on the calendar. */
	readonly lit: ReadonlySet<string>;
	/** The item selected on the calendar, by its key. */
	readonly selected: string | undefined;
	/** The item dragged, by its key. */
	readonly dragged: string | undefined;
	readonly now: number;
	/** Where it is; folded away, it keeps which of its groups are open. */
	readonly split: Pick<ListSplit, "side" | "at" | "folded" | "swap" | "panels">;
	readonly onOpen: (item: Item) => void;
	/** A row was pressed: it may become a drag. */
	readonly onPress: (event: PointerEvent, item: Item) => void;
	/** A day's heading was pressed. */
	readonly onDay: (day: Date) => void;
	readonly onCreate: () => void;
};

export function Menu({ data, lit, selected, dragged, now, split, onOpen, onPress, onDay, onCreate }: MenuProps) {
	const { t } = useMessages(messages);
	const { folded, side, at, swap, panels } = split;
	const { planned, toPlan, quiet } = useMemo(() => menuOf(data.items, now), [data.items, now]);
	const row = (item: Item, when?: string) => (
		<Row
			dragged={item.key === dragged}
			item={item}
			key={item.key}
			lit={lit.has(item.key)}
			now={now}
			onOpen={() => onOpen(item)}
			onPress={(event) => onPress(event, item)}
			// Cast: a task's id is the board's own.
			onUnplan={() => data.plan(item.id as TaskId, null)}
			selected={item.key === selected}
			when={when}
		/>
	);
	const nothing = planned.length + toPlan.length + quiet.length === 0;
	// Both kinds at once: the second to come would move the rows of the first from under the pointer.
	if (data.tasks.kind === "loading" || data.automations.kind === "loading")
		return <section aria-label={t("menu")} className={styles.menu} data-calendar-menu="" hidden={folded} />;
	return (
		<section
			aria-label={t("menu")}
			className={styles.menu}
			data-calendar-menu=""
			data-carried={panels.list.carried === undefined ? undefined : ""}
			hidden={folded}
			style={panels.list.carried}
		>
			<div className={styles.bar} data-calendar-bar="" onPointerDown={panels.list.onHandle}>
				<span className={styles.title}>{t("list")}</span>
				<button
					aria-label={t(MOVES[side][at])}
					data-calendar-swap=""
					onClick={swap}
					title={t(MOVES[side][at])}
					type="button"
				>
					<GripIcon />
				</button>
			</div>
			<div className={styles.scroll}>
				<Lack kind="tasks" source={data.tasks} text={t("noTasks")} />
				<Lack kind="automations" source={data.automations} text={t("noAutomations")} />
				{nothing && data.more === undefined ? <p className={styles.said}>{t("empty")}</p> : null}
				{planned.length === 0 ? null : (
					<div data-calendar-section="planned">
						{planned.map(({ heading, rows }) => {
							const name = heading === "earlier" ? t("earlier") : dayName(heading, now, t);
							const key = heading === "earlier" ? heading : dayKey(heading);
							return (
								<Group
									count={rows.length}
									heading={
										heading === "earlier" ? (
											<span className={styles.name} data-calendar-heading={key}>
												{name}
											</span>
										) : (
											<button
												className={styles.name}
												data-calendar-heading={key}
												onClick={() => onDay(heading)}
												type="button"
											>
												{name}
											</button>
										)
									}
									key={key}
									name={name}
								>
									{rows.map((item) => row(item, whenOf(item, heading === "earlier" ? DATE : TIME)))}
								</Group>
							);
						})}
					</div>
				)}
				{toPlan.length === 0 ? null : (
					<div data-calendar-section="toPlan">
						<Group count={toPlan.length} name={t("toPlan")}>
							{toPlan.map((item) => row(item))}
						</Group>
					</div>
				)}
				{quiet.length === 0 ? null : (
					<div data-calendar-section="quiet">
						<Group count={quiet.length} name={t("quiet")}>
							{quiet.map((item) => row(item))}
						</Group>
					</div>
				)}
				{data.more === undefined ? null : (
					<button className={styles.act} disabled={data.more.pending} onClick={data.more.load} type="button">
						{t("more")}
					</button>
				)}
			</div>
			{data.error === undefined || folded ? null : (
				<div className={styles.error} data-calendar-error="">
					<ErrorLine text={data.error} />
				</div>
			)}
			{data.automations.kind === "ready" ? (
				<button className={styles.act} data-calendar-new="" onClick={onCreate} type="button">
					<PlusIcon />
					{t("create")}
				</button>
			) : null}
		</section>
	);
}

/** What the bar's button does, by where the list is. */
const MOVES = {
	beside: { start: "moveToRight", end: "moveToLeft" },
	below: { start: "moveToBottom", end: "moveToTop" },
} as const;

/** Why one kind of item is not in the menu. */
function Lack({
	kind,
	source,
	text,
}: {
	readonly kind: "tasks" | "automations";
	readonly source: Source;
	readonly text: string;
}) {
	if (source.kind === "failed") return <ErrorLine text={source.error} />;
	return source.kind === "missing" ? (
		<p className={styles.said} data-calendar-missing={kind}>
			{text}
		</p>
	) : null;
}

/** A group: its head folds it and counts its rows. */
function Group({
	name,
	heading,
	count,
	children,
}: {
	readonly name: string;
	/** The name as it is drawn, where it is more than its words. */
	readonly heading?: ReactNode;
	readonly count: number;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [folded, setFolded] = useState(false);
	return (
		<section aria-label={name} className={styles.group}>
			<header className={styles.head}>
				<button
					aria-expanded={!folded}
					aria-label={t("fold", name)}
					className={styles.fold}
					onClick={() => setFolded(!folded)}
					type="button"
				>
					<ChevronIcon />
				</button>
				{heading ?? <span className={styles.name}>{name}</span>}
				<span className={styles.count}>{count}</span>
			</header>
			{folded ? null : <ul className={styles.rows}>{children}</ul>}
		</section>
	);
}

function Row({
	item,
	when,
	now,
	lit,
	selected,
	dragged,
	onOpen,
	onPress,
	onUnplan,
}: {
	readonly item: Item;
	/** Its time, in the group of a day. */
	readonly when: string | undefined;
	readonly now: number;
	readonly lit: boolean;
	readonly selected: boolean;
	readonly dragged: boolean;
	readonly onOpen: () => void;
	readonly onPress: (event: PointerEvent) => void;
	readonly onUnplan: () => void;
}) {
	const { t } = useMessages(messages);
	const status = item.kind === "automation" ? statusOf(item, now) : "";
	return (
		<li
			className={styles.row}
			data-calendar-dragged={dragged ? "" : undefined}
			data-calendar-item={item.key}
			data-calendar-selected={selected ? "" : undefined}
			data-lit={lit ? "" : undefined}
			onPointerDown={onPress}
		>
			<button className={styles.open} onClick={onOpen} title={status || undefined} type="button">
				<span className={styles.icon}>{item.kind === "task" ? <TaskIcon /> : <AutomationIcon />}</span>
				<span className={styles.words}>
					<span className={styles.line}>
						{when === undefined ? null : <span className={styles.when}>{when}</span>}
						<span className={styles.title}>{titleOf(item)}</span>
					</span>
					{item.kind === "automation" ? <Chips item={item} status={status} /> : null}
				</span>
			</button>
			{item.kind === "task" && item.plan ? (
				<IconButton
					aria-label={`${t("unplan")}: ${item.title}`}
					className={styles.unplan}
					data-calendar-unplan=""
					onClick={onUnplan}
					onPointerDown={(event) => event.stopPropagation()}
					title={t("unplan")}
				>
					<UnplanIcon />
				</IconButton>
			) : null}
		</li>
	);
}

/** An automation's chat, how it repeats, and how it stands where that is not simply waiting. */
function Chips({ item, status }: { readonly item: AutomationItem; readonly status: string }) {
	return (
		<span className={styles.chips}>
			{item.chat === undefined ? null : <span className={styles.chip}>{item.chat}</span>}
			{item.every === undefined ? null : <span className={styles.chip}>{everyWords(item.every)}</span>}
			{status !== "" && (item.failed || item.phase !== "waiting") ? (
				<span className={styles.chip} data-failed={item.failed ? "" : undefined}>
					{status}
				</span>
			) : null}
		</span>
	);
}

const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
const DAY: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" };

/** When `item` is, in the reader's language and zone; nothing for an automation that waits without saying for when. */
function whenOf(item: Item, format: Intl.DateTimeFormatOptions): string | undefined {
	const at = item.kind === "task" ? item.plan?.start : item.nextAt;
	return at === undefined ? undefined : new Intl.DateTimeFormat(undefined, format).format(at);
}

function dayName(day: Date, now: number, t: (key: "today" | "tomorrow") => string): string {
	const today = new Date(now);
	if (sameDay(day, today)) return t("today");
	if (sameDay(day, addDays(today, 1))) return t("tomorrow");
	return day.toLocaleDateString(undefined, DAY);
}
