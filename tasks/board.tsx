// The Tasks app: this Pi's board, wherever Pi asks the app to draw (the board is the Pi's, not a place's). Five
// columns of cards, a filter by title above them, New task. A card moves by a drag onto a column or by its own column
// picker; a press on its title opens it. The cards are read from the server's board and followed: a change by anyone,
// a person or an agent, shows as it commits. A move shows at the press and is put right by the server's answer.
//
// A card starts a session (Start session): the server makes it, says the task to it and links the two. From then on
// the card says how the session stands, read from the session's row in Pi (its `activity`: followed, kept by the
// server, so no worker is asked), and a press on that opens the session where Pi opens it (Coding).

import { Button, IconButton, Link } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	type AppProps,
	ErrorLine,
	NotAvailable,
	SearchField,
	SheetFrame,
	useAction,
	useHeld,
	useLinks,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type DragEvent, startTransition, useEffect, useOptimistic, useState } from "react";
import { type Column, changed, columnsOf, PRIORITY_LABELS, SESSION_LABELS, sessionState } from "./cards.ts";
import { ColumnIcon, FlagIcon, PlayIcon } from "./icons.tsx";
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
									board={board}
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

/**
 * One card: its title (a press opens the task), its column's picker, Start session or how its session stands, and its
 * priority where it has one.
 */
function CardView({
	board,
	card,
	dragging,
	onDrag,
	onDragEnd,
	onMove,
	onOpen,
}: {
	readonly board: BoardCalls;
	readonly card: Card;
	readonly dragging: boolean;
	readonly onDrag: (task: TaskId) => void;
	readonly onDragEnd: () => void;
	readonly onMove: (task: TaskId, column: Column) => void;
	readonly onOpen: () => void;
}) {
	// The card's own call: one card's start never makes another's busy.
	const starting = useAction(board);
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
				{card.session === undefined ? (
					<IconButton
						aria-label={`Start a session for ${card.title}`}
						data-tasks-start=""
						disabled={starting.pending}
						onClick={() => void starting.run((ctx) => board.start({ task: card.id }, ctx))}
						title="Start session"
					>
						<PlayIcon />
					</IconButton>
				) : (
					<SessionLink session={card.session} />
				)}
				{card.priority === "none" ? null : (
					<span className={styles.priority} data-priority={card.priority}>
						<FlagIcon />
						{PRIORITY_LABELS[card.priority]}
					</span>
				)}
			</div>
			<ErrorLine text={starting.error} />
		</article>
	);
}

/** What a card reads of its session. */
const ACTIVITY = ["activity"] as const;

/** Where a link out of the app goes: where the target itself opens (a session: Coding). */
const ITS_OWN = { kind: "default" } as const;

/** How a card's session stands, as a link to it; plain words once the session is gone or out of the reader's reach. */
function SessionLink({ session }: { readonly session: WorkspaceId }) {
	const hold = useWorkspace(session, ACTIVITY);
	const links = useLinks();
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
		case "failed":
			return (
				<span className={styles.session} data-tasks-session="gone">
					Session gone
				</span>
			);
		case "ready": {
			const state = sessionState(hold.held.data.activity);
			return (
				<Link
					aria-label={`Session: ${SESSION_LABELS[state]}. Open it.`}
					className={styles.session}
					data-tasks-session={state}
					title="Open the session"
					href={links.href({ kind: "workspace", workspace: session }, ITS_OWN)}
				>
					<WorkingMark working={state === "working"} />
					{SESSION_LABELS[state]}
				</Link>
			);
		}
	}
}
