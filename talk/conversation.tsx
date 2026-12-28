// A conversation in the main area: its messages, the composer, and in their place what stands in the way (an invite not
// opened yet, a device not let in).

import { Button, Composer, Heading, IconButton, Link, Notice, Stack, Text } from "@earendil-works/elanor-react";
import type { PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CloseIcon,
	ErrorLine,
	Menu,
	NotAvailable,
	SheetFrame,
	type ThingViewProps,
	useAction,
	useLinks,
	useNarrowViewport,
	usePageSlot,
	usePeople,
	usePopup,
	usePublicHref,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useChats } from "./chats.ts";
import { LinkAgain } from "./contacts.tsx";
import { Digits, NotLetIn, TheirDevices } from "./devices.tsx";
import { type Held, useLine, useOwnStanding, useTalk } from "./hold.tsx";
import { MoreIcon, PassIcon } from "./icons.tsx";
import {
	type Line,
	type LineState,
	type NewPicture,
	PICTURE_MAX,
	PICTURE_TYPES,
	type Picture,
	type Shown,
} from "./line.ts";
import type { Contact, ConversationKind } from "./own.ts";
import { Draft } from "./own.web.ts";
import { SendToPi } from "./send.tsx";
import { ShareChat } from "./share.tsx";
import styles from "./talk.module.css";
import { type Part, partsOf, TEXT_MAX } from "./words.ts";

const TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const LIST = new Intl.ListFormat("en");
const DATE = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" });
/** Messages of one sender within this stand together, with one time. */
const TOGETHER_MS = 5 * 60 * 1000;

function dayOf(at: number, now = Date.now()): string {
	const day = (time: number) => new Date(time).toDateString();
	if (day(at) === day(now)) return "Today";
	return day(at) === day(now - 24 * 60 * 60 * 1000) ? "Yesterday" : DATE.format(at);
}

/** The view of a conversation's thing (web.tsx). */
export function ConversationView({ thing, held }: ThingViewProps<typeof ConversationKind>) {
	const talk = useTalk();
	const contact = talk?.rows.find((row) => row.thing === thing);
	const action = useAction(held);
	const join = held.can.open?.join;
	const joins = talk !== undefined && contact === undefined && join !== undefined && !talk.me.owner;
	const { run } = action;
	const [tried, setTried] = useState(false);
	useEffect(() => {
		// Come by the invite's link: from now on the conversation is theirs.
		// Nothing comes of it for someone else: an Admin of Global, a contact with another link.
		if (joins)
			void run((ctx) => join!(ctx)).then(() => {
				setTimeout(() => setTried(true), 1000);
			});
	}, [joins, join, run]);
	if (talk === undefined || (joins && !tried)) return <ErrorLine text={action.error} />;
	if (contact === undefined) return <NotAvailable />;
	return <Conversation contact={contact} key={thing} talk={talk} thing={thing} />;
}

function Conversation({ thing, contact, talk }: { thing: ThingId; contact: Contact; talk: Held }) {
	const { line, state, seen, trouble } = useLine(thing, talk.me.person);
	const sheet = useSheet();
	const { name, host, here } = contact;
	return (
		<div className={styles.talk} data-talk={state?.kind ?? "loading"}>
			<header className={styles.top}>
				<Heading level={2} size={5}>
					{name}
				</Heading>
				<span className={styles.quiet} data-talk-here={String(here)}>
					{here ? "Here now" : ""}
				</span>
				<More
					host={host}
					onCheck={() => sheet.open("check")}
					onDevices={() => sheet.open("devices")}
					state={state}
				/>
			</header>
			{state === undefined || line === undefined || state.kind === "loading" ? (
				<div className={styles.scroller} />
			) : state.kind === "ready" ? (
				<Messages contact={contact} line={line} onSeen={seen} state={state} talk={talk} />
			) : (
				<>
					<InTheWay contact={contact} line={line} state={state} talk={talk} />
					<div className={styles.foot}>
						<Asks line={line} name={name} state={state} />
					</div>
				</>
			)}
			{sheet.isOpen("check") && state?.digits !== undefined ? (
				<SheetFrame onClose={sheet.close} title={`Check it's ${name}`}>
					<Stack align="stretch" gap="medium">
						<div className={styles.digits} data-talk-digits="">
							{state.digits}
						</div>
						<Text>
							{name} sees the same numbers under Check it's them, and the same devices. Go through both with them
							in a way you trust, such as in person. If anything differs, someone is in between: don't write
							anything private.
						</Text>
						<Their devices={state.theirs} title={`${name}'s devices`} />
						<Their devices={state.yours} title="Your devices" />
					</Stack>
				</SheetFrame>
			) : null}
			{sheet.isOpen("devices") ? (
				<SheetFrame onClose={sheet.close} title={`${name}'s devices`}>
					<TheirDevices me={talk.me.person} name={name} thing={thing} />
				</SheetFrame>
			) : null}
			{/* Something that keeps failing behind the page (a key that could not be passed on). */}
			<ErrorLine text={trouble} />
		</div>
	);
}

function Their({ title, devices }: { readonly title: string; readonly devices: LineState["theirs"] }) {
	return (
		<div data-talk-devices="">
			<Text className={styles.quiet}>{title}</Text>
			{devices.map(({ id, name, at }) => (
				<Text key={id}>
					{name}, since {dayOf(at).toLowerCase()} {WHEN.format(at)}
				</Text>
			))}
		</div>
	);
}

function More({
	state,
	host,
	onCheck,
	onDevices,
}: {
	readonly state: LineState | undefined;
	readonly host: boolean;
	readonly onCheck: () => void;
	readonly onDevices: () => void;
}) {
	const menu = usePopup();
	if (state?.digits === undefined) return null;
	return (
		<Menu.Root popup={menu}>
			<Menu.Trigger
				render={
					<IconButton aria-label="More" data-talk-top-more="" hierarchy="tertiary">
						<MoreIcon />
					</IconButton>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end">
					<Menu.Popup>
						<Menu.Item data-talk-check="" onClick={onCheck}>
							Check it's them…
						</Menu.Item>
						{host ? <Menu.Item onClick={onDevices}>Devices…</Menu.Item> : null}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** What stands in the messages' place while the conversation can't be read or written here. */
function InTheWay({ contact, line, state, talk }: { contact: Contact; line: Line; state: LineState; talk: Held }) {
	const own = useOwnStanding(talk);
	const action = useAction();
	const { name, host, person, thing } = contact;
	const said = (words: string, more?: ReactNode) => (
		<div className={styles.state} data-talk-state={state.kind}>
			<Text>{words}</Text>
			{more}
			<ErrorLine text={action.error} />
		</div>
	);
	if (host && person === undefined)
		return (
			<div className={styles.state} data-talk-state="invited">
				<LinkAgain name={name} thing={thing} />
			</div>
		);
	if (host && own.kind !== "in" && own.kind !== "loading" && own.kind !== "none")
		return (
			<div className={styles.state} data-talk-state={own.kind}>
				<NotLetIn own={own} talk={talk} />
			</div>
		);
	switch (state.kind) {
		case "unsupported":
			return said("This browser can't keep the keys Talk needs. Update it, or leave its private window.");
		case "alone":
			return said(
				host
					? `${name} hasn't opened this Pi since you added them. You can write once they do.`
					: `${name} has to open this Pi once. You can write then.`,
			);
		case "asks":
			return host
				? said("Getting your messages from one of your other devices…")
				: said(
						`${name} has to let this device in. Tell them this number: they allow it if they see the same one.`,
						<>
							<Digits>{state.number}</Digits>
							{state.before.length === 0 ? null : (
								<Text className={styles.quiet} data-talk-before="">
									Here as you already: {LIST.format(state.before.map((device) => device.name))}. If you don't
									know {state.before.length === 1 ? "it" : "one of them"}, tell {name} before anything else:
									someone may have opened your invite first.
								</Text>
							)}
						</>,
					);
		case "confirm":
			return said(
				`This device was let in. Did ${name} tell you they allowed it, with this number? If not, don't go on: ask them.`,
				<>
					<Digits>{state.number}</Digits>
					<Button
						data-talk-confirm=""
						onClick={() => void action.run(() => line.confirm())}
						pending={action.pending}
					>
						Yes, they did
					</Button>
				</>,
			);
		case "refused":
			return said(`${name} said this device is not yours, so it can't read the conversation.`);
		case "out":
			return said(`${name} took this device out of the conversation.`);
		case "changed":
			return said(
				host
					? `The devices ${name} had are not in this conversation any more. That happens if this Pi was restored; it can also be someone in between.`
					: `${name} lost their devices and started over. If you doubt it, ask them another way first.`,
				<Button data-talk-go-on="" onClick={() => void action.run(() => line.accept())} pending={action.pending}>
					Continue
				</Button>,
			);
		case "swapped":
			return said(
				`This conversation was between other people when this device saw it last. Only a change on the Pi's server does that. Don't write here, and tell ${name} another way.`,
			);
		default:
			return null;
	}
}

// --- messages --------------------------------------------------------------------------------------------------------

function Messages({
	contact,
	talk,
	line,
	state,
	onSeen,
}: {
	readonly contact: Contact;
	readonly talk: Held;
	readonly line: Line;
	readonly state: LineState;
	readonly onSeen: (seq: number) => void;
}) {
	const { messages, older, sending } = state;
	const newest = messages.at(-1)?.seq ?? 0;
	useEffect(() => {
		if (newest === 0) return;
		const look = () => {
			if (document.visibilityState === "visible") onSeen(newest);
		};
		look();
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	}, [newest, onSeen]);
	const top = useRef<HTMLDivElement>(null);
	const oldest = messages[0]?.seq;
	useEffect(() => {
		const mark = top.current;
		if (mark === null || !older || oldest === undefined) return;
		const watch = new IntersectionObserver(([entry]) => {
			// Failed: the next look at the top asks again.
			if (entry?.isIntersecting) line.older().catch(() => {});
		});
		watch.observe(mark);
		return () => watch.disconnect();
		// Anew for each page: one that doesn't push the top out of sight is followed by the next.
	}, [line, older, oldest]);
	const bases = useBases();
	const field = useRef<ComposerActions>(null);
	// A guest with no chat has nowhere to send a message on to.
	const passes = (useChats("send")?.length ?? 0) > 0;
	return (
		<>
			{/* A picture dropped on the messages goes where one dropped on the field does. */}
			<section
				aria-label="Messages"
				className={styles.scroller}
				data-talk-messages=""
				onDragOver={(event) => {
					if (event.dataTransfer.types.includes("Files")) event.preventDefault();
				}}
				onDrop={(event) => {
					const files = [...event.dataTransfer.files];
					if (files.length === 0) return;
					event.preventDefault();
					field.current?.attach(files);
				}}
			>
				{/* One child, so the reversed scroller keeps its order. */}
				<div>
					{older ? <div ref={top} style={{ blockSize: 1 }} /> : null}
					{messages.length + sending.length === 0 ? (
						<Text className={styles.start}>
							Only the two of you can read this. Say hello.
							{contact.host
								? ""
								: " The key stays in this browser. Sign in with Radius to come back on another device: without an account, this browser is the only one that can read it."}
						</Text>
					) : null}
					<ol aria-label={`Conversation with ${contact.name}`} className={styles.messages}>
						{messages.map((message, at) => (
							<Message
								after={messages[at + 1]}
								bases={bases}
								before={messages[at - 1]}
								key={message.id}
								line={line}
								contact={contact}
								message={message}
								passes={passes}
								talk={talk}
							/>
						))}
						{sending.map((each) => (
							<li
								className={styles.message}
								data-mine=""
								data-starts=""
								data-talk-sending={String(each.failed)}
								key={each.id}
							>
								{each.text === "" ? null : (
									<div className={styles.bubble}>
										<Words bases={bases} contact={contact} text={each.text} />
									</div>
								)}
								<div className={styles.time}>
									{each.failed ? (
										<>
											Not sent.{" "}
											<Button
												density="compact"
												hierarchy="tertiary"
												onClick={() => void line.again(each.id)}
											>
												Try again
											</Button>{" "}
											<Button
												density="compact"
												hierarchy="tertiary"
												onClick={() => void line.again(each.id, true)}
											>
												Delete
											</Button>
										</>
									) : each.pictures.length > 0 ? (
										"Sending the picture…"
									) : (
										"Sending…"
									)}
								</div>
							</li>
						))}
					</ol>
				</div>
			</section>
			<Told messages={messages} name={contact.name} />
			<div className={styles.foot}>
				{state.number === undefined ? null : (
					<Text className={styles.quiet}>
						If {contact.name} is asked whether this is you, your number is <Digits>{state.number}</Digits>.
					</Text>
				)}
				<Asks line={line} name={contact.name} state={state} />
				<Write field={field} line={line} name={contact.name} thing={contact.thing} />
			</div>
		</>
	);
}

/** Says a new message of the other's to a screen reader, not those that were there. */
function Told({ messages, name }: { readonly messages: readonly Shown[]; readonly name: string }) {
	const newest = messages.at(-1);
	const [since] = useState(newest?.seq ?? 0);
	const said = newest !== undefined && newest.seq > since && newest.mine !== true ? newest : undefined;
	return (
		<div aria-live="polite" className={styles.hidden}>
			{said === undefined
				? ""
				: `${name}: ${said.kind !== "read" ? "a message that can't be shown" : said.text || "a picture"}`}
		</div>
	);
}

const WHEN = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function Asks({ state, line, name }: { readonly state: LineState; readonly line: Line; readonly name: string }) {
	return state.asking.map((device) => <Ask device={device} key={device.id} line={line} name={name} />);
}

function Ask({ device, line, name }: { device: LineState["asking"][number]; line: Line; name: string }) {
	const action = useAction();
	return (
		<Notice.Root data-talk-ask={device.id}>
			<Notice.Icon />
			<Notice.Title>
				{name} is on a new device: {device.name}, {dayOf(device.at).toLowerCase()} {WHEN.format(device.at)}. Allow
				it only if they see <Digits>{device.number}</Digits> on it: ask them.
				{action.error === undefined ? "" : ` ${action.error}`}
			</Notice.Title>
			<Notice.Actions>
				<Notice.Action data-talk-allow="" onClick={() => void action.run(() => line.allow(device))}>
					Allow
				</Notice.Action>
				<Notice.Action data-talk-refuse="" onClick={() => void action.run(() => line.refuse(device))}>
					Not them
				</Notice.Action>
			</Notice.Actions>
		</Notice.Root>
	);
}

function Message({
	message,
	before,
	after,
	line,
	contact,
	talk,
	bases,
	passes,
}: {
	readonly message: Shown;
	readonly before: Shown | undefined;
	readonly after: Shown | undefined;
	readonly line: Line;
	readonly contact: Contact;
	readonly talk: Held;
	readonly bases: readonly string[];
	readonly passes: boolean;
}) {
	const { name } = contact;
	const sheet = useSheet();
	const { at, mine, kind, text, pictures } = message;
	const newDay = before === undefined || dayOf(before.at) !== dayOf(at);
	const together = (other: Shown | undefined) =>
		other !== undefined &&
		other.mine === mine &&
		Math.abs(other.at - at) < TOGETHER_MS &&
		dayOf(other.at) === dayOf(at);
	return (
		<>
			{newDay ? <li className={styles.day}>{dayOf(at)}</li> : null}
			<li
				className={styles.message}
				data-mine={mine === true ? "" : undefined}
				data-starts={together(before) ? undefined : ""}
				data-talk-message={kind}
			>
				<span className={styles.hidden}>
					{kind !== "read" ? "Someone" : mine === true ? "You" : name}, {TIME.format(at)}:
				</span>
				{pictures.length === 0 ? null : (
					<div className={styles.pictures}>
						{pictures.map((picture) => (
							<Shot key={picture.id} line={line} message={message} name={name} picture={picture} />
						))}
					</div>
				)}
				{kind === "read" ? (
					text === "" ? null : (
						<div className={styles.said}>
							<div className={styles.bubble}>
								<Words bases={bases} contact={contact} text={text} />
							</div>
							{passes ? (
								<IconButton
									aria-label="Send to Pi…"
									className={styles.pass}
									data-talk-to-pi=""
									density="compact"
									hierarchy="tertiary"
									onClick={() => sheet.open("pass")}
									title="Send to Pi…"
								>
									<PassIcon />
								</IconButton>
							) : null}
							{sheet.isOpen("pass") ? (
								<SheetFrame onClose={sheet.close} title="Send to Pi">
									<SendToPi
										from={mine === true ? talk.me.name : name}
										onDone={sheet.close}
										said={text}
										talk={talk}
									/>
								</SheetFrame>
							) : null}
						</div>
					)
				) : (
					<div className={`${styles.bubble} ${styles.waiting} ${styles.quiet}`}>
						{kind === "locked"
							? "This message is from before this device was let in, and can't be read on it."
							: "This message could not be checked, so it is not shown. It may not be from either of you."}
					</div>
				)}
				{together(after) ? null : (
					<time className={styles.time} dateTime={new Date(at).toISOString()}>
						{message.moved ? `Sent ${dayOf(at)} ${TIME.format(at)}, by their device's clock` : TIME.format(at)}
					</time>
				)}
			</li>
		</>
	);
}

/** How this Pi's addresses start, as the page is open and as links to it are shared. */
function useBases(): readonly string[] {
	const whole = usePublicHref();
	return useMemo(() => {
		const shared = whole?.("/");
		return [
			location.origin,
			...(shared === undefined ? [] : [new URL(shared, location.origin).href.replace(/\/$/, "")]),
		];
	}, [whole]);
}

function Words({ text, bases, contact }: { text: string; bases: readonly string[]; contact: Contact }) {
	const parts = useMemo(() => partsOf(text, bases), [text, bases]);
	return parts.map((part, at) => <Piece contact={contact} key={`${at} ${part.kind}`} part={part} />);
}

function Piece({ part, contact }: { readonly part: Part; readonly contact: Contact }) {
	switch (part.kind) {
		case "text":
			return part.text;
		case "code":
			return part.block ? (
				<pre className={styles.block}>{part.text}</pre>
			) : (
				<code className={styles.code}>{part.text}</code>
			);
		case "place":
			return <PlaceLink contact={contact} workspace={part.workspace as WorkspaceId} />;
		case "link":
			return (
				<Link href={part.href} rel="noopener noreferrer" target="_blank">
					{part.href}
				</Link>
			);
	}
}

/** A link to a place of this Pi: an agent chat by its name, for whoever may open it. */
function PlaceLink({ workspace, contact }: { workspace: WorkspaceId; contact: Contact }) {
	const hold = useWorkspace(workspace, ["info"]);
	const links = useLinks();
	const [sharing, setSharing] = useState(false);
	if (hold.kind === "loading") return <span className={styles.quiet}>A chat…</span>;
	if (hold.kind !== "ready")
		return (
			<span className={styles.quiet} data-talk-place="none">
				A chat not shared with you
			</span>
		);
	const { info } = hold.held.data;
	const { person, name } = contact;
	const mayShare = info.kind === SessionWorkspace.name && hold.held.can.share !== undefined;
	return (
		<>
			<Link data-talk-place={workspace} href={links.href({ kind: "workspace", workspace }, { kind: "default" })}>
				{info.name}
			</Link>
			{mayShare && person !== undefined ? (
				<Unshared chat={workspace} name={name} onShare={() => setSharing(true)} person={person} />
			) : null}
			{sharing && person !== undefined ? (
				<ShareChat chat={workspace} name={name} onClose={() => setSharing(false)} person={person} />
			) : null}
		</>
	);
}

/** Share with …, while they can't open the chat a message links to. */
function Unshared({
	chat,
	person,
	name,
	onShare,
}: {
	chat: WorkspaceId;
	person: PersonId;
	name: string;
	onShare: () => void;
}) {
	const people = usePeople(chat);
	if (people.kind !== "ready") return null;
	if (people.rows.some(({ party }) => party.kind === "person" && party.person === person)) return null;
	return (
		<Button data-talk-share-with="" density="compact" hierarchy="tertiary" onClick={onShare}>
			Share with {name}…
		</Button>
	);
}

/** A message's picture, fetched and opened as it is shown; pressed, it shows whole. */
function Shot({ line, message, picture, name }: { line: Line; message: Shown; picture: Picture; name: string }) {
	const [url, setUrl] = useState<string>();
	const [failed, setFailed] = useState(false);
	const [tries, setTries] = useState(0);
	const sheet = useSheet();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again
	useEffect(() => {
		setFailed(false);
		let gone = false;
		let made: string | undefined;
		line.picture({ n: message.n }, picture).then(
			(bytes) => {
				if (gone) return;
				made = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: picture.type }));
				setUrl(made);
			},
			() => {
				if (!gone) setFailed(true);
			},
		);
		return () => {
			gone = true;
			if (made !== undefined) URL.revokeObjectURL(made);
		};
	}, [line, message.n, picture, tries]);
	const label = `Picture from ${message.mine === true ? "you" : name}`;
	const room = { aspectRatio: `${picture.width} / ${picture.height}`, inlineSize: Math.min(picture.width, 480) };
	if (failed)
		return (
			<div className={`${styles.waiting} ${styles.bubble}`}>
				This picture didn't come.{" "}
				<Button density="compact" hierarchy="tertiary" onClick={() => setTries((before) => before + 1)}>
					Try again
				</Button>
			</div>
		);
	if (url === undefined) return <div className={`${styles.picture} ${styles.waiting}`} style={room} />;
	return (
		<>
			<button
				aria-label={label}
				className={styles.press}
				data-talk-picture=""
				onClick={() => sheet.open("picture")}
				type="button"
			>
				<img alt={label} className={styles.picture} src={url} style={room} />
			</button>
			{sheet.isOpen("picture") ? (
				<SheetFrame onClose={sheet.close} title={label}>
					<img alt={label} className={styles.whole} src={url} />
				</SheetFrame>
			) : null}
		</>
	);
}

// --- writing ---------------------------------------------------------------------------------------------------------

/** What the message field can be asked. */
type ComposerActions = NonNullable<NonNullable<ComponentProps<typeof Composer.Root>["actionsRef"]>["current"]>;

type PictureDraft = NewPicture & { readonly key: string };

/** Pictures waiting in a conversation's field, for this page's life. */
const waiting = new Map<string, readonly PictureDraft[]>();

async function drafted(file: File): Promise<PictureDraft> {
	const bitmap = await createImageBitmap(file);
	const { width, height } = bitmap;
	bitmap.close();
	const bytes = new Uint8Array(await file.arrayBuffer());
	return { key: crypto.randomUUID(), type: file.type, width, height, bytes };
}

function DraftPicture({ draft }: { readonly draft: PictureDraft }) {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		const made = URL.createObjectURL(new Blob([draft.bytes as Uint8Array<ArrayBuffer>], { type: draft.type }));
		setUrl(made);
		return () => URL.revokeObjectURL(made);
	}, [draft]);
	return <img alt="" src={url} />;
}

function Write({
	thing,
	line,
	name,
	field,
}: {
	readonly thing: ThingId;
	readonly line: Line;
	readonly name: string;
	readonly field: RefObject<ComposerActions | null>;
}) {
	const [text, setText] = usePageSlot(Draft, thing);
	const [pictures, keep] = useState<readonly PictureDraft[]>(() => waiting.get(thing) ?? []);
	const [trouble, setTrouble] = useState<string>();
	// Ready to write as it opens, as an agent's chat is; not where that brings up a keyboard.
	const narrow = useNarrowViewport();
	useEffect(() => {
		if (!narrow) field.current?.focus({ at: "end" });
	}, [narrow, field]);
	const setPictures = (change: (there: readonly PictureDraft[]) => readonly PictureDraft[]) =>
		keep((there) => {
			const next = change(there);
			waiting.set(thing, next);
			return next;
		});
	const attach = async (files: readonly File[]) => {
		setTrouble(undefined);
		for (const file of files) {
			if (!(PICTURE_TYPES as readonly string[]).includes(file.type))
				setTrouble("Only pictures can be sent: PNG, JPEG, GIF or WebP.");
			else if (file.size > PICTURE_MAX) setTrouble("The picture is larger than 10 MB.");
			else {
				const draft = await drafted(file).catch(() => undefined);
				if (draft === undefined) setTrouble("The picture can't be read.");
				else setPictures((there) => [...there, draft].slice(0, 10));
			}
		}
	};
	const send = () => {
		const said = text.trim();
		if (said === "" && pictures.length === 0) return;
		if (said.length > TEXT_MAX) {
			setTrouble(`The message is too long: ${said.length} of ${TEXT_MAX} characters.`);
			return;
		}
		setTrouble(undefined);
		setText("");
		setPictures(() => []);
		void line.send(
			said,
			pictures.map(({ key: _key, ...picture }) => picture),
		);
	};
	return (
		<Composer.Root
			actionsRef={field}
			onAttach={(files) => void attach(files)}
			onSubmit={send}
			onValueChange={(value) => setText(value.map((part) => (typeof part === "string" ? part : "")).join(""))}
			toText={(value) => value.map((part) => (typeof part === "string" ? part : "")).join("")}
			value={text === "" ? [] : [text]}
		>
			<Composer.Panel>
				{trouble === undefined && pictures.length === 0 ? null : (
					<Composer.Header>
						<ErrorLine text={trouble} />
						<div className={styles.drafts}>
							{pictures.map((draft) => (
								<div className={styles.draft} data-talk-draft="" key={draft.key}>
									<DraftPicture draft={draft} />
									<IconButton
										aria-label="Take the picture out"
										density="compact"
										hierarchy="tertiary"
										onClick={() => setPictures((there) => there.filter((each) => each !== draft))}
									>
										<CloseIcon />
									</IconButton>
								</div>
							))}
						</div>
					</Composer.Header>
				)}
				<Composer.InputGroup>
					<Composer.Prompt aria-label={`Message ${name}`} placeholder={`Message ${name}…`} />
					<Composer.Controls className={styles.controls}>
						<Composer.Attach accept={PICTURE_TYPES.join(",")} aria-label="Add a picture" />
						<Composer.Submit />
					</Composer.Controls>
				</Composer.InputGroup>
			</Composer.Panel>
		</Composer.Root>
	);
}
