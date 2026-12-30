// What is open in the calendar's tab: a task's own form (the board's), or an automation's own settings (the Automation
// plugin's), each with the way back to the calendar.

import { Button } from "@earendil-works/elanor-react";
import {
	ArrowBackIcon,
	ErrorLine,
	useLinks,
	useMessages,
	useTargetNames,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { ThingSettingsPane } from "@earendil-works/pi-roam/v1/web/things";
import type { SideTabNameProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import type { TaskId } from "../tasks/contract.ts";
import { TaskForm } from "../tasks/task-sheet.tsx";
import styles from "./calendar.module.css";
import { useBoard } from "./data.tsx";
import { messages } from "./messages.ts";
import type { Open } from "./route.ts";

type Ways = {
	/** Back to the calendar, as a step of its own. */
	readonly onBack: () => void;
	/** Back to it because what was open is gone: its address goes with it. */
	readonly onGone: () => void;
};

export function OpenItem({ open, ...ways }: { readonly open: Open } & Ways) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.open}>
			<div>
				<Button
					data-calendar-back=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={ways.onBack}
				>
					{t("back")}
				</Button>
			</div>
			{open.kind === "task" ? <Task task={open.task} {...ways} /> : <Automation open={open} {...ways} />}
		</div>
	);
}

function Task({ task, onBack, onGone }: { readonly task: TaskId } & Ways): ReactNode {
	const { t } = useMessages(messages);
	const hold = useBoard();
	const card = hold.kind === "ready" ? hold.held.data.cards.find(({ id }) => id === task) : undefined;
	const gone = hold.kind === "ready" && card === undefined;
	const leave = useEffectEvent(onGone);
	useEffect(() => {
		if (gone) leave();
	}, [gone]);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <p data-calendar-missing="tasks">{t("noTasks")}</p>;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return card && <TaskForm board={hold.held.plain} card={card} onDone={onBack} />;
	}
}

const MANAGE = ["move", "delete"] as const;

function Automation({ open, onGone }: { readonly open: Extract<Open, { kind: "automation" }> } & Ways) {
	const links = useLinks();
	// Deleted or moved away, its settings lead up to its chat's settings page: here, up is the calendar.
	const host: ViewHost = {
		open: (target, to) => {
			if (target.kind === "workspace" && target.workspace === open.workspace && to?.kind === "settings") onGone();
			else links.open(target, to);
		},
	};
	return (
		<ViewHostProvider value={host}>
			<ThingSettingsPane manage={MANAGE} thing={open.thing} workspace={open.workspace} />
		</ViewHostProvider>
	);
}

/** The tab says what is open in it. Draws nothing. */
export function CalendarTabName({ value, onName }: SideTabNameProps<Open | undefined>) {
	const { t } = useMessages(messages);
	const task = value?.kind === "task" ? value.task : undefined;
	const thing = value?.kind === "automation" ? value.thing : undefined;
	const board = useBoard(task !== undefined);
	const things = useTargetNames({ things: thing === undefined ? [] : [thing] }).things;
	const name =
		thing !== undefined
			? things.get(thing)?.name
			: board.kind === "ready"
				? board.held.data.cards.find(({ id }) => id === task)?.title
				: undefined;
	const title = name === undefined ? undefined : t("tab", name);
	useEffect(() => onName(title), [onName, title]);
	return null;
}
