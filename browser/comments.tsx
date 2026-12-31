// Comments on the page: a press or a drag says on what, a card beside it takes the words, and they go to the chat, one at
// once or several together. What was not sent stays until it is, or is taken away.

import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, CloseSmallIcon, Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import styles from "./browser.module.css";
import { WordsIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import type { Annotation, BrowserState, Point, Region, Viewport } from "./protocol.ts";
import { cardPlace, drawnIn, isHere, type Note, outlined, pinPlaces, placeNow, shortAddress } from "./rules.ts";
import type { Act } from "./use-browser.ts";

/** Sends comments to the chat with a message for all; fails with why, in words for the person. */
export type Send = (annotations: Annotation[], message: string) => Promise<void>;

/** The open card. `known`: its comment is among the kept ones, and changes only once it is saved. */
type Card = { readonly note: Note; readonly text: string; readonly known: boolean };

/** What somebody wrote about a chat's pages and did not send yet, and how far they are with it. */
type Written = {
	/** Whether a press on the page says what to comment on. The page keeps its size as long. */
	readonly on: boolean;
	readonly notes: readonly Note[];
	readonly card: Card | undefined;
	/** For all comments. */
	readonly message: string;
	readonly sending: boolean;
	readonly sent: boolean;
	/** Why the last send failed. */
	readonly failure: string | undefined;
};

/** One chat's comments, outside its panel: a turned phone or a narrowed window gets a new panel, and has to find them. */
class Desk {
	now: Written = {
		on: false,
		notes: [],
		card: undefined,
		message: "",
		sending: false,
		sent: false,
		failure: undefined,
	};
	/** The last comment's number. */
	serial = 0;
	readonly #heard = new Set<() => void>();
	readonly read = () => this.now;
	readonly hear = (changed: () => void) => {
		this.#heard.add(changed);
		return () => this.#heard.delete(changed);
	};
	put(change: Partial<Written>) {
		this.now = { ...this.now, ...change };
		for (const changed of this.#heard) changed();
	}
}

/** As long as Pi's page is open. */
const desks = new Map<string, Desk>();
export function deskOf(chat: string): Desk {
	const desk = desks.get(chat) ?? new Desk();
	desks.set(chat, desk);
	return desk;
}

export type Comments = ReturnType<typeof useComments>;

export function useComments({
	desk,
	state,
	page,
	act,
	pinned,
	commented,
	send,
}: {
	readonly desk: Desk;
	readonly state: BrowserState | undefined;
	/** Whether a page is shown: without one there is nothing to point at, but what was kept can still be changed. */
	readonly page: boolean;
	readonly act: Act;
	/** The elements whose places the panel asks after. */
	readonly pinned: RefObject<readonly string[]>;
	/** The tabs with comments on them, while somebody comments. */
	readonly commented: RefObject<ReadonlySet<string>>;
	readonly send: Send;
}) {
	const { on, notes, card, message, sending, sent, failure } = useSyncExternalStore(desk.hear, desk.read);
	const [area, setArea] = useState<Region>();

	useEffect(() => {
		const shown = on ? [...notes, ...(card ? [card.note] : [])] : [];
		commented.current = new Set(shown.map(({ tab }) => tab));
		const here = shown.filter(({ tab }) => tab === state?.active);
		pinned.current = [...new Set(here.flatMap(({ anchor }) => (anchor ? [anchor.selector] : [])))];
	});
	useEffect(() => {
		if (!sent) return;
		const timer = setTimeout(() => desk.put({ sent: false }), 10_000);
		return () => clearTimeout(timer);
	}, [sent, desk]);

	/** The kept comments, with the open card's words: a kept one whose words were all erased is none any more. */
	function withCard(): readonly Note[] {
		if (!card) return notes;
		const comment = card.text.trim();
		if (!comment) return card.known ? notes.filter(({ id }) => id !== card.note.id) : notes;
		const note = { ...card.note, annotation: { ...card.note.annotation, comment } };
		return card.known ? notes.map((each) => (each.id === note.id ? note : each)) : [...notes, note];
	}
	/** The message for all is theirs, and so is why they were not sent: both go with the last of them. */
	function put(all: readonly Note[]) {
		desk.put(all.length > 0 ? { notes: all } : { notes: all, message: "", failure: undefined });
	}
	const drop = () => desk.put({ card: undefined });
	function keep() {
		put(withCard());
		drop();
	}
	/** The card goes because of something else: its words are kept, and without any the comment stays as it was. */
	function putAside() {
		if (card?.text.trim()) keep();
		else drop();
	}
	function start() {
		desk.put({ on: true, sent: false, failure: undefined });
		act({ action: "takeover" });
	}
	function leave() {
		putAside();
		setArea(undefined);
		desk.put({ on: false });
	}

	return {
		on,
		notes,
		card,
		area,
		message,
		/** Whether the foot sends: the card does with words in it, and these too; an empty one stands in nobody's way. */
		sends: !card?.text.trim() && withCard().length > 0,
		sending,
		sent,
		failure,
		start,
		leave,
		setArea,
		setMessage: (text: string) => desk.put({ message: text }),
		dismiss: () => desk.put({ failure: undefined }),
		/** The person pointed at something. A card with words in it stays where it is. */
		pick(place: Point | Region) {
			if (sending || card?.text.trim() || !state) return;
			const tab = state.active;
			act({ action: "annotate", ...place }, ({ annotation, anchor }) => {
				// It can come late: after the end of commenting, or once something was written.
				const { now } = desk;
				if (!annotation || !now.on || now.sending || now.card?.text.trim()) return;
				desk.put({ card: { note: { id: ++desk.serial, tab, annotation, anchor }, text: "", known: false } });
			});
		},
		write: (text: string) => desk.put({ card: card && { ...card, text } }),
		drop,
		keep,
		open(note: Note) {
			if (sending || card?.note.id === note.id) return;
			putAside();
			if (!on && page) start();
			desk.put({ card: { note, text: note.annotation.comment, known: true } });
		},
		remove(note: Note) {
			put(notes.filter(({ id }) => id !== note.id));
			if (card?.note.id === note.id) drop();
		},
		async deliver() {
			const all = withCard();
			if (sending || all.length === 0) return;
			keep();
			desk.put({ sending: true, sent: false, failure: undefined });
			try {
				await send(
					all.map(({ annotation }) => annotation),
					message.trim(),
				);
				put([]);
				desk.put({ on: false, sent: true });
			} catch (reason) {
				desk.put({ failure: reason instanceof Error ? reason.message : String(reason) });
			} finally {
				desk.put({ sending: false });
			}
		},
	};
}

const isSend = ({ key, metaKey, ctrlKey, nativeEvent }: KeyboardEvent) =>
	key === "Enter" && (metaKey || ctrlKey) && !nativeEvent.isComposing;

/** Over the page: what is commented on, each with its number, and the card. Without a page the card alone. */
export function CommentLayer({
	comments,
	state,
	room,
	toPage,
}: {
	readonly comments: Comments;
	readonly state: BrowserState | undefined;
	readonly room: Viewport;
	/** Gives the page the focus back once the card is gone. */
	readonly toPage: () => void;
}) {
	const { t } = useMessages(messages);
	const { notes, card, area } = comments;
	const drawn = state ? drawnIn(state, room) : { x: 0, y: 0, ...room };
	const scale = state ? drawn.width / state.viewport.width : 1;
	const all = card && !card.known ? [...notes, card.note] : notes;
	const shown = all.flatMap((note, index) => {
		const place = state && placeNow(note, state);
		const outline = place && outlined(place, scale, drawn);
		return outline ? [{ note, number: index + 1, outline }] : [];
	});
	const pins = pinPlaces(
		shown.map(({ outline }) => outline),
		drawn,
	);
	const beside = shown.find(({ note }) => note.id === card?.note.id)?.outline;
	const boxOf = ({ x, y, width, height }: Region) => ({ left: x, top: y, width, height });
	return (
		<>
			<div className={styles.over} style={boxOf(drawn)}>
				{shown.map(({ note, outline }) =>
					// Only the open one's: many outlines at once would hide the page.
					note.id === card?.note.id ? (
						<div className={styles.outline} data-browser-outline="" key={note.id} style={boxOf(outline)} />
					) : null,
				)}
				{area ? (
					<div className={styles.outline} style={boxOf(outlined(area, scale, drawn) ?? { ...area, width: 0 })} />
				) : null}
				{shown.map(({ note, number }, index) => (
					<button
						aria-label={t("pin", number)}
						aria-pressed={note.id === card?.note.id}
						className={styles.pin}
						data-browser-pin={number}
						key={note.id}
						onClick={() => comments.open(note)}
						style={{ left: pins[index]?.x, top: pins[index]?.y }}
						title={note.annotation.comment || undefined}
						type="button"
					>
						{number}
					</button>
				))}
			</div>
			{card ? (
				<CommentCard
					card={card}
					comments={comments}
					key={card.note.id}
					number={all.findIndex(({ id }) => id === card.note.id) + 1}
					place={beside && { ...beside, x: beside.x + drawn.x, y: beside.y + drawn.y }}
					room={room}
					toPage={toPage}
				/>
			) : null}
		</>
	);
}

function CommentCard({
	card,
	comments,
	number,
	place,
	room,
	toPage,
}: {
	readonly card: Card;
	readonly comments: Comments;
	readonly number: number;
	/** Where in the stage its place is; none out of view. */
	readonly place: Region | undefined;
	readonly room: Viewport;
	readonly toPage: () => void;
}) {
	const { t } = useMessages(messages);
	const touch = matchMedia("(pointer: coarse)").matches;
	const at = touch ? undefined : cardPlace(place, room);
	const empty = !card.text.trim();
	const drop = () => {
		comments.drop();
		toPage();
	};
	return (
		<form
			aria-label={t("pin", number)}
			className={styles.card}
			data-browser-card={at ? "beside" : "foot"}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === "Escape") {
					event.stopPropagation();
					drop();
				} else if (isSend(event) && !empty) {
					event.preventDefault();
					void comments.deliver();
				}
			}}
			onSubmit={(event) => {
				event.preventDefault();
				void comments.deliver();
			}}
			style={at}
		>
			<div className={styles.cardHead}>
				<span>{t("pin", number)}</span>
				<IconButton
					aria-label={t("discard")}
					data-browser-discard=""
					density="compact"
					hierarchy="tertiary"
					onClick={drop}
					title={t("discard")}
				>
					<CloseSmallIcon />
				</IconButton>
			</div>
			<TextArea
				aria-label={t("comment")}
				autoFocus
				className={styles.writing}
				onFocus={({ currentTarget: field }) => field.setSelectionRange(field.value.length, field.value.length)}
				onValueChange={comments.write}
				placeholder={t("commentHint")}
				rows={3}
				value={card.text}
			/>
			<div className={styles.cardFoot}>
				<Button
					data-browser-add=""
					disabled={empty && !card.known}
					hierarchy="secondary"
					onClick={() => {
						comments.keep();
						toPage();
					}}
				>
					{t(card.known ? (empty ? "takeAway" : "save") : "addAnother")}
				</Button>
				<Button data-browser-send="" disabled={empty} hierarchy="primary" type="submit">
					{t("send")}
				</Button>
			</div>
		</form>
	);
}

/** In the foot while comments wait: how many, all of them at a press, and their way to the chat. */
export function Kept({ comments, state }: { readonly comments: Comments; readonly state: BrowserState | undefined }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { notes, sending, sends } = comments;
	const kept = t("keptComments", notes.length);
	const message = comments.message.trim() !== "";
	const waiting = message ? t("withMessage", kept) : kept;
	return (
		<>
			<Popover.Root popup={popup}>
				<Popover.Trigger
					render={
						<Button
							aria-label={waiting}
							className={styles.count}
							data-browser-comments=""
							disabled={sending}
							hierarchy="tertiary"
							title={waiting}
						/>
					}
				>
					<ChatBubbleIcon />
					{notes.length}
					{message ? (
						<span className={styles.along} data-browser-with-message="">
							<WordsIcon />
						</span>
					) : null}
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner align="start" side="top" sideOffset={8}>
						<Popover.Popup aria-label={kept} className={styles.kept} data-browser-comment-list="">
							<ul>
								{notes.map((note, index) => {
									const here = state !== undefined && isHere(note, state);
									return (
										<li key={note.id}>
											<button
												className={styles.choice}
												data-browser-comment-of={index + 1}
												onClick={() => {
													popup.onOpenChange(false);
													comments.open(note);
												}}
												type="button"
											>
												<span className={styles.number}>{index + 1}</span>
												<span className={styles.about}>
													{note.annotation.comment}
													{here ? null : (
														<span className={styles.quiet}>{shortAddress(note.annotation.url)}</span>
													)}
												</span>
											</button>
											<IconButton
												aria-label={t("remove", index + 1)}
												data-browser-remove={index + 1}
												density="compact"
												hierarchy="tertiary"
												onClick={(event) => {
													// The list stays open: it closes once nothing in it has the focus.
													event.currentTarget
														.closest<HTMLElement>("[data-browser-comment-list]")
														?.focus({ preventScroll: true });
													comments.remove(note);
												}}
												title={t("remove", index + 1)}
											>
												<CloseSmallIcon />
											</IconButton>
										</li>
									);
								})}
							</ul>
							<TextArea
								aria-label={t("forAll")}
								className={styles.writing}
								data-browser-message=""
								onKeyDown={(event) => {
									if (!isSend(event)) return;
									event.preventDefault();
									popup.onOpenChange(false);
									void comments.deliver();
								}}
								onValueChange={comments.setMessage}
								placeholder={t("forAllHint")}
								rows={2}
								value={comments.message}
							/>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
			{sends || sending ? (
				<Button
					className={styles.handBack}
					data-browser-send=""
					hierarchy="primary"
					onClick={() => void comments.deliver()}
					pending={sending}
				>
					{t("send")}
				</Button>
			) : null}
		</>
	);
}
