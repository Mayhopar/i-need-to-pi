// A task's form, in a sheet: a new task (title, description, priority, the column it starts in) or one opened from
// its card (the same fields, and Delete, which asks first). Cmd/Ctrl+Enter saves. Saving an opened task sends only
// the fields that differ from the card as it is now, so a change someone else made meanwhile to another field stays.

import { Button, Field, Form, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ConfirmPopover, ErrorLine, type Owned, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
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
	TITLE_MAX,
} from "./cards.ts";
import type { Card, TaskId } from "./own.ts";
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
		args: { title: string; description: string; priority: Priority; column: Column },
		ctx: Context,
	): Promise<unknown>;
	move(args: { task: TaskId; column: Column }, ctx: Context): Promise<unknown>;
	update(
		args: { task: TaskId; title?: string; description?: string; priority?: Priority },
		ctx: Context,
	): Promise<unknown>;
	remove(args: { task: TaskId }, ctx: Context): Promise<unknown>;
	start(args: { task: TaskId }, ctx: Context): Promise<unknown>;
};

/** The form of `card`, or of a new task without one; `onDone` once it saved or deleted. */
export function TaskForm({
	card,
	board,
	onDone,
}: {
	readonly card: Card | undefined;
	readonly board: BoardCalls;
	readonly onDone: () => void;
}) {
	const [title, setTitle] = useState(card?.title ?? "");
	const [description, setDescription] = useState(card?.description ?? "");
	const [priority, setPriority] = useState<Priority>(card?.priority ?? "none");
	const [column, setColumn] = useState<Column>(card?.column ?? "backlog");
	const action = useAction(board);

	const clean = cleanTitle(title);
	const dirty =
		card === undefined ||
		clean !== card.title ||
		description !== card.description ||
		priority !== card.priority ||
		column !== card.column;
	const ready = clean !== null && dirty;

	const save = async () => {
		if (clean === null || !dirty) return;
		const result = await action.run(async (ctx) => {
			if (card === undefined) return board.add({ title: clean, description, priority, column }, ctx);
			const texts = {
				...(clean === card.title ? {} : { title: clean }),
				...(description === card.description ? {} : { description }),
				...(priority === card.priority ? {} : { priority }),
			};
			if (Object.keys(texts).length > 0) await board.update({ task: card.id, ...texts }, ctx);
			if (column !== card.column) await board.move({ task: card.id, column }, ctx);
			return null;
		});
		if (result.kind === "done") onDone();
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
								onDone();
							}}
							text="The task is removed from the board for good."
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
