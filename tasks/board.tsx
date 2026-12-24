// The Tasks app: this Pi's board, wherever Pi asks the app to draw (the board is the Pi's, not a place's). Five
// columns of cards, a filter by title above them, New task. A card moves by a drag onto a column or by its own column
// picker; a press on its title opens it. The cards are read from the server's board and followed: a change by anyone,
// a person or an agent, shows as it commits. A move shows at the press and is put right by the server's answer.

import { Button } from "@earendil-works/elanor-react";
import {
	AddIcon,
	type AppProps,
	ErrorLine,
	NotAvailable,
	SearchField,
	SheetFrame,
	useAction,
	useHeld,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type DragEvent, startTransition, useEffect, useOptimistic, useState } from "react";
import { type Column, changed, columnsOf, PRIORITY_LABELS } from "./cards.ts";
import { ColumnIcon, FlagIcon } from "./icons.tsx";
import { Board, type Card, type TaskId } from "./own.ts";
import { Pick } from "./pick.tsx";
import { type BoardCalls, COLUMN_OPTIONS, TaskForm } from "./task-sheet.tsx";
import styles from "./tasks.module.css";

/** What the app reads of the board. */
const READ = ["cards"] as const;

type Move = { readonly task: TaskId; readonly column: Column };

/** The app (see the file's head). */
export function BoardApp(_props: AppProps) {
	const hold = useHeld(Board, {}, READ);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return (
				<div className={styles.app} data-tasks="unavailable">
					<NotAvailable />
				</div>
			);
		case "failed":
			return (
				<div className={styles.app} data-tasks="failed">
					<ErrorLine text={hold.error} />
				</div>
			);
		case "ready":
			return <BoardView board={hold.held.plain} cards={hold.held.data.cards} />;
	}
}

function BoardView({ board, cards }: { readonly board: BoardCalls; readonly cards: readonly Card[] }) {
	const [query, setQuery] = useState("");
	const [opened, setOpened] = useState<TaskId>();
	const [dragging, setDragging] = useState<TaskId>();
	const [over, setOver] = useState<Column>();
	const sheet = useSheet();
	const action = useAction(board);

	// A move as the person made it, until the server's cards say the same (or it was refused: then it goes back).
	const [shown, guess] = useOptimistic(cards, (now, move: Move) =>
		now.map((card) => (card.id === move.task ? (changed(card, { column: move.column }) ?? card) : card)),
	);
	const move = (task: TaskId, column: Column) => {
		if (shown.find((card) => card.id === task)?.column === column) return;
		startTransition(async () => {
			guess({ task, column });
			// `overlap`: a second card moved while the first's call is out goes too.
			await action.overlap((ctx) => board.move({ task, column }, ctx));
		});
	};

	const openedCard = opened === undefined ? undefined : cards.find((card) => card.id === opened);
	const { close } = sheet;
	const editing = sheet.isOpen("task");
	// A task deleted elsewhere while its sheet is open leaves nothing to edit.
	useEffect(() => {
		if (editing && openedCard === undefined) close();
	}, [editing, openedCard, close]);

	const drop = (column: Column) => (event: DragEvent) => {
		event.preventDefault();
		setOver(undefined);
		if (dragging !== undefined) move(dragging, column);
		setDragging(undefined);
	};

	return (
		<div className={styles.app} data-tasks="ready">
			<header className={styles.head}>
				<h1 className={styles.title}>Tasks</h1>
				<div className={styles.filter}>
					<SearchField
						autoFocus={false}
						clearLabel="Clear the filter"
						data={{ "data-tasks-filter": "" }}
						onChange={setQuery}
						placeholder="Filter by title"
						value={query}
					/>
				</div>
				<Button data-tasks-new="" iconStart={<AddIcon />} onClick={() => sheet.open("new")}>
					New task
				</Button>
			</header>
			<ErrorLine text={action.error} />
			<div className={styles.columns}>
				{columnsOf(shown, query).map(({ column, label, cards: inside }) => (
					<section
						aria-label={label}
						className={styles.column}
						data-over={over === column ? "" : undefined}
						data-tasks-column={column}
						key={column}
						onDragLeave={(event) => {
							if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(undefined);
						}}
						onDragOver={(event) => {
							if (dragging === undefined) return;
							event.preventDefault();
							event.dataTransfer.dropEffect = "move";
							if (over !== column) setOver(column);
						}}
						onDrop={drop(column)}
					>
						<h2 className={styles.columnHead}>
							<ColumnIcon column={column} />
							<span>{label}</span>
							<span className={styles.count}>{inside.length}</span>
						</h2>
						<div className={styles.cards}>
							{inside.map((card) => (
								<CardView
									card={card}
									dragging={dragging === card.id}
									key={card.id}
									onDrag={setDragging}
									onDragEnd={() => {
										setDragging(undefined);
										setOver(undefined);
									}}
									onMove={move}
									onOpen={() => {
										setOpened(card.id);
										sheet.open("task");
									}}
								/>
							))}
							{inside.length === 0 ? (
								<p className={styles.empty}>{query.trim() === "" ? "No tasks" : "No matching tasks"}</p>
							) : null}
						</div>
					</section>
				))}
			</div>
			{sheet.isOpen("new") ? (
				<SheetFrame onClose={sheet.close} title="New task">
					<TaskForm board={board} card={undefined} onDone={sheet.close} />
				</SheetFrame>
			) : null}
			{editing && openedCard !== undefined ? (
				<SheetFrame onClose={sheet.close} title="Task">
					<TaskForm board={board} card={openedCard} key={openedCard.id} onDone={sheet.close} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** One card: its title (a press opens the task), its column's picker and its priority where it has one. */
function CardView({
	card,
	dragging,
	onDrag,
	onDragEnd,
	onMove,
	onOpen,
}: {
	readonly card: Card;
	readonly dragging: boolean;
	readonly onDrag: (task: TaskId) => void;
	readonly onDragEnd: () => void;
	readonly onMove: (task: TaskId, column: Column) => void;
	readonly onOpen: () => void;
}) {
	return (
		<article
			className={styles.card}
			data-dragging={dragging ? "" : undefined}
			data-tasks-card={card.id}
			draggable
			onDragEnd={onDragEnd}
			onDragStart={(event) => {
				event.dataTransfer.setData("text/plain", card.title);
				event.dataTransfer.effectAllowed = "move";
				onDrag(card.id);
			}}
		>
			<button className={styles.open} onClick={onOpen} type="button">
				<span className={styles.titleText}>{card.title}</span>
			</button>
			<div className={styles.foot}>
				<Pick
					label={`Column of ${card.title}`}
					onPick={(column) => onMove(card.id, column)}
					options={COLUMN_OPTIONS}
					quiet
					value={card.column}
				/>
				{card.priority === "none" ? null : (
					<span className={styles.priority} data-priority={card.priority}>
						<FlagIcon />
						{PRIORITY_LABELS[card.priority]}
					</span>
				)}
			</div>
		</article>
	);
}
