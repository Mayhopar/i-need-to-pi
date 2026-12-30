// A task's form, in a sheet: a new task (title, description, priority, the column it starts in, when it is planned) or
// one opened from its card (the same fields, and Delete, which asks first). Cmd/Ctrl+Enter saves.
// Saving an opened task sends, in one call, only the fields the person changed since the sheet opened: the form keeps
// the card as it was then and compares with that, so a field someone else changed meanwhile and the form never touched
// stays theirs.

import { Button, Field, Form, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ConfirmPopover, ErrorLine, type Owned, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	COLUMNS,
	type Column,
	cleanTitle,
	DESCRIPTION_MAX,
	fieldTime,
	isSave,
	LABELS,
	LENGTH_DEFAULT,
	lengthLabel,
	lengthsWith,
	PLAN_START_MAX,
	PLAN_START_MIN,
	PRIORITIES,
	PRIORITY_LABELS,
	type Priority,
	planOf,
	saveChange,
	TITLE_MAX,
} from "./cards.ts";
import type { Card, Plan, TaskId } from "./contract.ts";
import { type Option, Pick } from "./pick.tsx";
import styles from "./tasks.module.css";

export const COLUMN_OPTIONS: readonly Option<Column>[] = COLUMNS.map((value) => ({ value, label: LABELS[value] }));
const PRIORITY_OPTIONS: readonly Option<Priority>[] = PRIORITIES.map((value) => ({
	value,
	label: PRIORITY_LABELS[value],
}));

/** The board's calls a form makes. */
export type BoardCalls = Owned & {
	add(
		args: { title: string; description: string; priority: Priority; column: Column; plan?: Plan },
		ctx: Context,
	): Promise<unknown>;
	move(args: { task: TaskId; column: Column }, ctx: Context): Promise<unknown>;
	update(
		args: {
			task: TaskId;
			title?: string;
			description?: string;
			priority?: Priority;
			column?: Column;
			plan?: Plan | null;
		},
		ctx: Context,
	): Promise<unknown>;
	remove(args: { task: TaskId }, ctx: Context): Promise<unknown>;
	start(args: { task: TaskId }, ctx: Context): Promise<unknown>;
	standing(args: { task: TaskId }, ctx: Context): Promise<"none" | "live" | "archived" | "removed">;
};

/**
 * The form of `card`, or of a new task without one; `onDone` once it saved or deleted, unless the form has gone by
 * then (its sheet closed while the call was out: whatever is open now is not its to close).
 */
export function TaskForm({
	card,
	board,
	onDone,
}: {
	readonly card: Card | undefined;
	readonly board: BoardCalls;
	readonly onDone: () => void;
}) {
	// The card as it was when the form opened: what the fields start from and what a save compares with.
	const [opened] = useState(card);
	const [title, setTitle] = useState(opened?.title ?? "");
	const [description, setDescription] = useState(opened?.description ?? "");
	const [priority, setPriority] = useState<Priority>(opened?.priority ?? "none");
	const [column, setColumn] = useState<Column>(opened?.column ?? "backlog");
	const [start, setStart] = useState(opened?.plan === undefined ? "" : fieldTime(opened.plan.start));
	const [minutes, setMinutes] = useState(opened?.plan?.minutes ?? LENGTH_DEFAULT);
	const action = useAction(board);
	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const done = () => {
		if (shown.current) onDone();
	};

	const clean = cleanTitle(title);
	const draft = { title, description, priority, column };
	const plan = planOf(opened?.plan, start, minutes);
	const change = opened === undefined ? null : saveChange(opened, { ...draft, plan });
	const ready = clean !== null && (opened === undefined || (change !== null && Object.keys(change).length > 0));

	const save = async () => {
		if (clean === null || !ready) return;
		const result = await action.run(async (ctx) =>
			opened === undefined
				? board.add({ ...draft, title: clean, ...(plan === null ? {} : { plan }) }, ctx)
				: board.update({ task: opened.id, ...change }, ctx),
		);
		if (result.kind === "done") done();
	};

	return (
		<Form
			aria-label={card === undefined ? "New task" : "Task"}
			onFormSubmit={() => void save()}
			onKeyDown={(event) => {
				const { key, metaKey, ctrlKey } = event;
				if (!isSave({ key, metaKey, ctrlKey, isComposing: event.nativeEvent.isComposing })) return;
				event.preventDefault();
				// As the button does: the form checks its fields first, so a half typed date is said and not saved.
				event.currentTarget.requestSubmit();
			}}
		>
			<Stack align="stretch" gap="medium">
				<Field.Root>
					<Field.Label>Title</Field.Label>
					<Input
						autoFocus={card === undefined}
						data-tasks-title=""
						maxLength={TITLE_MAX}
						onValueChange={setTitle}
						value={title}
					/>
				</Field.Root>
				<Field.Root>
					<Field.Label>Description</Field.Label>
					<TextArea
						className={styles.description}
						data-tasks-description=""
						maxLength={DESCRIPTION_MAX}
						onValueChange={setDescription}
						rows={8}
						value={description}
					/>
				</Field.Root>
				<div className={styles.picks}>
					<Labelled label="Column">
						<Pick label="Column" onPick={setColumn} options={COLUMN_OPTIONS} value={column} />
					</Labelled>
					<Labelled label="Priority">
						<Pick label="Priority" onPick={setPriority} options={PRIORITY_OPTIONS} value={priority} />
					</Labelled>
				</div>
				<Planned
					minutes={minutes}
					onMinutes={setMinutes}
					onStart={setStart}
					own={opened?.plan?.minutes}
					start={start}
				/>
				<ErrorLine text={action.error} />
				<div className={styles.actions}>
					{card === undefined ? null : (
						<ConfirmPopover
							act="Delete"
							onConfirm={async (ctx) => {
								await board.remove({ task: card.id }, ctx);
								done();
							}}
							text={
								card.session === undefined
									? "The task is removed from the board for good."
									: "The task is removed from the board for good. Its session stays and keeps running."
							}
							title="Delete this task?"
							trigger={
								<Button data-tasks-delete="" hierarchy="tertiary" semantic="negative">
									Delete
								</Button>
							}
						/>
					)}
					<span className={styles.hint}>
						{card === undefined ? "⌘ / Ctrl + Enter to add" : "⌘ / Ctrl + Enter to save"}
					</span>
					<Button data-tasks-save="" disabled={!ready} pending={action.pending} type="submit">
						{card === undefined ? "Add task" : "Save"}
					</Button>
				</div>
			</Stack>
		</Form>
	);
}

/**
 * When the task is planned: its start as the date field's text (the reader's zone), its length, and Clear. A date left
 * half typed, or out of a plan's bounds, is the field's own to say: the form saves nothing until it is whole or cleared.
 */
function Planned({
	start,
	minutes,
	own,
	onStart,
	onMinutes,
}: {
	readonly start: string;
	readonly minutes: number;
	/** The length the task had when its form opened: offered whatever it is. */
	readonly own: number | undefined;
	readonly onStart: (start: string) => void;
	readonly onMinutes: (minutes: number) => void;
}) {
	const field = useRef<HTMLInputElement>(null);
	const check = useRef<{ validate(): void }>(null);
	const clear = () => {
		// A half typed field is already empty to the page, so its parts are cleared on the field itself; asked again, it
		// takes back what it said.
		if (field.current !== null) field.current.value = "";
		check.current?.validate();
		onStart("");
	};
	return (
		<div className={styles.picks}>
			<Field.Root actionsRef={check}>
				<Field.Label>Planned</Field.Label>
				<div className={styles.plan}>
					<Field.Control
						className={styles.time}
						data-tasks-plan-start=""
						max={fieldTime(PLAN_START_MAX)}
						min={fieldTime(PLAN_START_MIN)}
						onValueChange={onStart}
						ref={field}
						type="datetime-local"
						value={start}
					/>
					<Button data-tasks-plan-clear="" hierarchy="tertiary" onClick={clear}>
						Clear
					</Button>
				</div>
				<Field.Error data-tasks-plan-error="">
					Finish the date and time, from 2000 to 2099, or clear it.
				</Field.Error>
			</Field.Root>
			<Labelled label="Length">
				<Pick
					data={{ "data-tasks-plan-minutes": "" }}
					disabled={start === ""}
					label="Length"
					onPick={(length) => onMinutes(Number(length))}
					options={lengthsWith(own).map((length) => ({ value: `${length}`, label: lengthLabel(length) }))}
					value={`${minutes}`}
				/>
			</Labelled>
		</div>
	);
}

/** A picker under its name: a group, not a field (a field lends its one control its label; a dropdown has its own). */
function Labelled({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div className={styles.labelled}>
			<span className={styles.label}>{label}</span>
			{children}
		</div>
	);
}
