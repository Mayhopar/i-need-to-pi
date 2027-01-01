// How the page's components hold Talk: the contacts, a conversation's line for as long as something shows it, and the
// two things a page does with nothing on screen: this browser comes into the person's devices, and keys a device lacks
// are sealed for it.

import { PI_WORKSPACE, type ThingId } from "@earendil-works/pi-roam/v1";
import { type Action, useAction, useHeld, useLinks, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { enter, Line, type LineState, Outbox, thisDevice, type Wire } from "./line.ts";
import { type Contact, Contacts, Conversation } from "./own.ts";
import { deviceName, vaultOf } from "./vault.ts";

/** A call's answer or its refusal, in the reader's words: for code that needs the one or the other. */
export async function answered<T>(asked: ReturnType<Action["overlap"]>): Promise<T> {
	const result = await asked;
	if (result.kind === "failed") throw new Error(result.error);
	return result.value as T;
}

/** The newest `value`, for calls made after the render that had it. */
function useNewest<T>(value: T): RefObject<T> {
	const newest = useRef(value);
	useLayoutEffect(() => {
		newest.current = value;
	});
	return newest;
}

/** The persons this page came into the devices of, or is about to: once is enough, however many parts of it ask. */
const entered = new Map<string, Promise<unknown>>();

/** The person's contacts, their own devices, and what is asked of them; `undefined` until they are there. */
export function useTalk() {
	const hold = useHeld(Contacts, {}, ["me", "rows", "own"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = useNewest(held?.plain);
	const { overlap } = useAction(held?.plain);
	/** Makes this browser one of the person's devices, or says which sign-in it uses now; `adds`: to add a contact. */
	const comeIn = useCallback(
		(person: string, adds = false): Promise<unknown> => {
			const there = entered.get(person);
			if (there !== undefined) return there;
			const made = enter(vaultOf(person), deviceName(), (device) =>
				answered(overlap(async (ctx) => plain.current!.enter({ ...device, adds }, ctx))),
			);
			entered.set(person, made);
			made.catch(() => entered.delete(person));
			return made;
		},
		[overlap, plain],
	);
	return held === undefined ? undefined : { ...held.data, plain: held.plain, enter: comeIn };
}
export type Held = NonNullable<ReturnType<typeof useTalk>>;

/**
 * How this browser stands among the person's own devices: `new` (not one of them yet, or by a sign-in that ended), `waits` (opened with a
 * link, and not allowed), `in`.
 */
export type OwnStanding = {
	readonly kind: "loading" | "unsupported" | "new" | "waits" | "in";
	readonly id: string | undefined;
};

export function useOwnStanding(talk: Held | undefined): OwnStanding {
	/** By person; `null`: this browser keeps no keys. */
	const [self, setSelf] = useState<{ readonly person: string; readonly id: string | null }>();
	const person = talk?.me.person;
	useEffect(() => {
		if (person === undefined) return;
		let gone = false;
		void thisDevice(vaultOf(person))
			// Whatever it was, this browser has no device: said, not left blank.
			.catch(() => undefined)
			.then((device) => {
				if (!gone) setSelf({ person, id: device?.id ?? null });
			});
		return () => {
			gone = true;
		};
	}, [person]);
	if (talk === undefined || self === undefined || self.person !== person) return { kind: "loading", id: undefined };
	if (self.id === null) return { kind: "unsupported", id: undefined };
	const row = talk.own.find(({ id }) => id === self.id);
	return { kind: row?.there !== true ? "new" : row.counts ? "in" : "waits", id: self.id };
}

const READ = ["about", "devices", "came", "boxes", "last"] as const;
const MENDED = ["about", "devices", "came", "boxes"] as const;

/** What is on its way or not sent, by conversation: kept for this page's life, never written down. */
const outboxes = new Map<string, Outbox>();

function outboxOf(thing: string): Outbox {
	const there = outboxes.get(thing) ?? new Outbox();
	outboxes.set(thing, there);
	return there;
}

/**
 * Conversation `thing`'s line for as long as the component is there; its state, and what it can be asked. With `reads`
 * false it only seals keys for devices that lack them.
 */
export function useLine(thing: ThingId | undefined, me: string | undefined, reads = true) {
	const hold = useHeld(Conversation, thing === undefined ? undefined : { thing }, reads ? READ : MENDED);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = useNewest(held?.plain);
	const { overlap } = useAction(held?.plain);
	const [state, setState] = useState<LineState>();
	const [line, setLine] = useState<Line>();
	const [trouble, setTrouble] = useState<string>();
	const there = held !== undefined;
	useEffect(() => {
		if (thing === undefined || me === undefined || !there) return;
		const ask = <A,>(call: (args: A, ctx: Parameters<Parameters<Action["overlap"]>[0]>[0]) => Promise<unknown>) => {
			return (args: A) => answered<never>(overlap((ctx) => call(args, ctx)));
		};
		const wire: Wire = {
			putKey: ask((args, ctx) => plain.current!.putKey(args, ctx)),
			putBoxes: ask((args, ctx) => plain.current!.putBoxes(args, ctx)),
			say: ask((args, ctx) => plain.current!.say(args, ctx)),
			page: ask((args, ctx) => plain.current!.page(args, ctx)),
			putPiece: ask((args, ctx) => plain.current!.putPiece(args, ctx)),
			getPiece: ask((args, ctx) => plain.current!.getPiece(args, ctx)),
		};
		const made = new Line({
			...{ thing, me, reads, wire, vault: vaultOf(me) },
			...(reads ? { outbox: outboxOf(thing) } : {}),
			onChange: () => {
				setTrouble(undefined);
				setState(made.state);
			},
			onError: (error) => setTrouble(error instanceof Error ? error.message : String(error)),
		});
		setLine(made);
		return () => {
			made.close();
			setLine(undefined);
			setState(undefined);
		};
	}, [thing, me, there, reads, overlap, plain]);
	const data = held?.data;
	useEffect(() => {
		if (line !== undefined && data !== undefined) line.see({ ...data, last: "last" in data ? data.last : 0 });
	}, [line, data]);
	const seen = useCallback(
		(seq: number) => void overlap(async (ctx) => plain.current?.seen({ seq }, ctx)),
		[overlap, plain],
	);
	return { hold, line, state, about: data?.about, seen, trouble };
}

/** What the page does with nothing of Talk on screen (the file's head). */
export function Keeper() {
	const talk = useTalk();
	const own = useOwnStanding(talk);
	const comeIn = talk?.enter;
	const person = talk?.me.person;
	const [failed, setFailed] = useState(0);
	// Who has neither a contact nor a device has no use for one yet. With devices it may be one that signed in anew: whether
	// it counts, and may add a contact, shows only once it came.
	const comes = talk !== undefined && talk.rows.length + talk.own.length > 0;
	useEffect(() => {
		if (!comes || comeIn === undefined || person === undefined) return;
		let later: ReturnType<typeof setTimeout> | undefined;
		comeIn(person).catch(() => {
			later = setTimeout(() => setFailed(failed + 1), Math.min(60_000, 1000 * 2 ** failed));
		});
		return () => clearTimeout(later);
	}, [comes, comeIn, person, failed]);
	if (talk === undefined) return null;
	return (
		<>
			{!talk.me.owner && talk.rows.length > 0 ? <Landing rows={talk.rows} /> : null}
			{talk.rows
				// Only a device that counts has a key to seal.
				.filter(({ lacks }) => lacks && own.kind === "in")
				.map(({ thing }) => (
					<Mender key={thing} me={talk.me.person} thing={thing} />
				))}
		</>
	);
}

/**
 * A guest with no chat shared who opens this Pi at its start: their conversation, not a start screen they can't use.
 * Once, as the page opens: from there they go where they like.
 */
function Landing({ rows }: { readonly rows: readonly Contact[] }) {
	const places = useRolePlaces(PI_WORKSPACE, {});
	const links = useLinks();
	// Pi's app on an Android home screen has `/pwa` in front of every address.
	const [start] = useState(() => /^\/(w\/[^/]+\/?)?$/.test(location.pathname.replace(/^\/pwa(?=\/|$)/, "")));
	const landed = useRef(false);
	const none = places.kind === "ready" && places.rows.length === 0;
	const [first] = rows;
	useEffect(() => {
		if (!start || !none || landed.current || first === undefined) return;
		landed.current = true;
		links.replace({ kind: "thing", workspace: first.place, thing: first.thing });
	}, [start, none, first, links]);
	return null;
}

function Mender({ thing, me }: { readonly thing: ThingId; readonly me: string }) {
	useLine(thing, me, false);
	return null;
}
