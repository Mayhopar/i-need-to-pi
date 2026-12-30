// A task's form, in a sheet: a new task (title, description, priority, the column it starts in) or one opened from
// its card (the same fields, and Delete, which asks first). Cmd/Ctrl+Enter saves. Saving an opened task sends, in
// one call, only the fields the person changed since the sheet opened: the form keeps the card as it was then and
// compares with that, so a field someone else changed meanwhile and the form never touched stays theirs.

import { Button, Field, Form, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ConfirmPopover, ErrorLine, type Owned, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	COLUMNS,
	type Column,
	cleanTitle,
	DESCRIPTION_MAX,
	isSave,
	LABELS,
	PRIORITIES,
	PRIORITY_LABELS,
	type Priority,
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
	const change = opened === undefined ? null : saveChange(opened, draft);
	const ready = clean !== null && (opened === undefined || (change !== null && Object.keys(change).length > 0));

	const save = async () => {
		if (clean === null || !ready) return;
		const result = await action.run(async (ctx) =>
			opened === undefined
				? board.add({ ...draft, title: clean }, ctx)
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
				void save();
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

/** A picker under its name: a group, not a field (a field lends its one control its label; a dropdown has its own). */
function Labelled({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div className={styles.labelled}>
			<span className={styles.label}>{label}</span>
			{children}
		</div>
	);
}
