// How the page's components hold Talk: the contacts, a conversation's line for as long as something shows it, and the
// two things a page does with nothing on screen: this device asks to be let in where the person has others, and keys a
// device lacks are sealed for it.

import { PI_WORKSPACE, type ThingId } from "@earendil-works/pi-roam/v1";
import { type Action, useAction, useHeld, useLinks, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { type Device, hostList, numberOf, type Standing } from "./devices.ts";
import {
	addCode,
	begin,
	type Helper,
	isAsked,
	Line,
	type LineState,
	markOwn,
	noteAllowed,
	noteAsked,
	type OwnWire,
	useCode as openWithCode,
	ownStanding,
	type Sending,
	thisDevice,
	type Wire,
} from "./line.ts";
import { type Contact, Contacts, Conversation } from "./own.ts";
import { RecoverySheet, showCode } from "./recovery.tsx";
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

/** A recovery code's keys, typed on this page: gone with it. By person. */
const helpers = new Map<string, Helper>();

export type Talk = {
	readonly me: { readonly person: string; readonly name: string; readonly owner: boolean };
	readonly rows: readonly Contact[];
	readonly own: readonly Device[];
};

/** The person's contacts, their own devices, and what is asked of them; `undefined` until they are there. */
export function useTalk() {
	const hold = useHeld(Contacts, {}, ["me", "rows", "own"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const plain = useNewest(held?.plain);
	const { overlap } = useAction(held?.plain);
	const wire = useMemo((): OwnWire & Pick<NonNullable<typeof held>["plain"], never> => {
		const ask = <A,>(call: (args: A, ctx: Parameters<Parameters<Action["overlap"]>[0]>[0]) => Promise<unknown>) => {
			return (args: A) => answered(overlap((ctx) => call(args, ctx)));
		};
		return {
			enter: ask((args, ctx) => plain.current!.enter(args, ctx)),
			let: ask((args, ctx) => plain.current!.let(args, ctx)),
			takeOut: ask((args, ctx) => plain.current!.takeOut(args, ctx)),
			startOver: ask((args, ctx) => plain.current!.startOver(args, ctx)),
		};
	}, [overlap, plain]);
	return held === undefined ? undefined : { ...(held.data as Talk), plain: held.plain, wire };
}
export type Held = NonNullable<ReturnType<typeof useTalk>>;

/** How this browser stands among the person's own devices. */
export type OwnStanding = {
	readonly kind: "loading" | "unsupported" | "none" | "in" | "asks" | "confirm" | "refused" | "changed";
	readonly id: string | undefined;
	readonly standing: Standing | undefined;
	/** The number each device that asks shows, by its id; this browser's own while it asks. */
	readonly numbers: Readonly<Record<string, string>>;
};

const NOT_YET: OwnStanding = { kind: "loading", id: undefined, standing: undefined, numbers: {} };

/** Told when the person said something of their own devices that no row says (`confirm`). */
const confirmed = new Set<() => void>();
export const tellConfirmed = () => {
	for (const each of confirmed) each();
};

export function useOwnStanding(talk: Pick<Talk, "me" | "own"> | undefined): OwnStanding {
	const [round, again] = useReducer((before: number) => before + 1, 0);
	useEffect(() => {
		confirmed.add(again);
		return () => void confirmed.delete(again);
	}, []);
	const [own, setOwn] = useState(NOT_YET);
	const person = talk?.me.person;
	const rows = talk?.own;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `round` looks again
	useEffect(() => {
		if (person === undefined || rows === undefined) return;
		let gone = false;
		void (async () => {
			const vault = vaultOf(person);
			const self = await thisDevice(vault, deviceName());
			const standing = await ownStanding(vault, person, rows);
			if (gone) return;
			const id = self?.id;
			const kind =
				id === undefined
					? "unsupported"
					: standing.broken
						? "changed"
						: rows.length === 0
							? "none"
							: standing.in.some((each) => each.id === id)
								? (await isAsked(vault, hostList(person)))
									? "confirm"
									: "in"
								: rows.find((each) => each.id === id)?.refused === true ||
										standing.out.some((each) => each.id === id)
									? "refused"
									: "asks";
			const list = hostList(person);
			if (kind === "asks") await noteAsked(vault, list);
			const own = (kind === "asks" || kind === "confirm") && id !== undefined ? [id] : [];
			const asking = [...standing.waiting.map((each) => each.id), ...own];
			const first = standing.first?.id ?? "";
			const numbers = Object.fromEntries(
				await Promise.all(asking.map(async (each) => [each, await numberOf(list, each, first)] as const)),
			);
			if (!gone) setOwn({ kind, id, standing, numbers });
		})().catch(() => {
			if (!gone) setOwn({ ...NOT_YET, kind: "unsupported" });
		});
		return () => {
			gone = true;
		};
	}, [person, rows, round]);
	return own;
}

/** What a person does with their own devices, from this one. */
export function ownActs(talk: Held) {
	const { person } = talk.me;
	const vault = vaultOf(person);
	const name = deviceName();
	const self = async () => {
		const device = await thisDevice(vault, name);
		if (device === undefined) throw new Error("This browser keeps no keys.");
		return device;
	};
	return {
		/** Begins the person's list, or begins it over, and shows the recovery code. */
		begin: async (over: boolean) => {
			await showCode(person, await begin({ vault, wire: talk.wire, person, name, over }));
		},
		/** A new recovery code in place of the ones there are, shown. */
		renew: async (standing: Standing) => {
			const { keys, id } = await self();
			const first = standing.first!.id;
			const next = await addCode({ wire: talk.wire, person, keys, by: id, first });
			await showCode(person, next);
			for (const device of standing.in)
				if (device.kind === "code") await markOwn({ wire: talk.wire, person, keys, by: id, device, as: "takeOut" });
		},
		mark: async (device: Device, as: "let" | "takeOut") => {
			const { keys, id } = await self();
			await markOwn({ wire: talk.wire, person, keys, by: id, device, as });
		},
		/** The person's word that they allowed this browser on another device. */
		confirm: async () => {
			await noteAllowed(vault, hostList(person));
			tellConfirmed();
		},
		/** Lets this device in by a typed code; whether it was the code. */
		code: async (code: string): Promise<boolean> => {
			const helper = await openWithCode({ vault, wire: talk.wire, person, name, rows: talk.own, code });
			if (helper !== undefined) helpers.set(person, helper);
			return helper !== undefined;
		},
		self,
	};
}

const READ = ["about", "devices", "boxes", "last"] as const;
const MENDED = ["about", "devices", "boxes"] as const;

/** What was not sent, by conversation: kept for this page's life, never written down. */
const unsent = new Map<string, readonly Sending[]>();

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
			enter: ask((args, ctx) => plain.current!.enter(args, ctx)),
			let: ask((args, ctx) => plain.current!.let(args, ctx)),
			takeOut: ask((args, ctx) => plain.current!.takeOut(args, ctx)),
			refuse: ask((args, ctx) => plain.current!.refuse(args, ctx)),
			putKey: ask((args, ctx) => plain.current!.putKey(args, ctx)),
			putBoxes: ask((args, ctx) => plain.current!.putBoxes(args, ctx)),
			say: ask((args, ctx) => plain.current!.say(args, ctx)),
			page: ask((args, ctx) => plain.current!.page(args, ctx)),
			putPiece: ask((args, ctx) => plain.current!.putPiece(args, ctx)),
			getPiece: ask((args, ctx) => plain.current!.getPiece(args, ctx)),
		};
		const made = new Line({
			...{ thing, me, reads, wire, name: deviceName(), vault: vaultOf(me), helper: helpers.get(me) },
			...(reads ? { unsent: unsent.get(thing) ?? [] } : {}),
			onChange: () => {
				if (reads) unsent.set(thing, made.state.sending);
				setTrouble(undefined);
				setState(made.state);
			},
			onError: (error) => setTrouble(error instanceof Error ? error.message : String(error)),
		});
		setLine(made);
		const look = () => made.look();
		confirmed.add(look);
		return () => {
			confirmed.delete(look);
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
	const asked = useRef(false);
	const wire = talk?.wire;
	const person = talk?.me.person;
	// The person has devices, and this browser is none of them yet: it asks, once.
	const asks = own.kind === "asks" && !talk?.own.some(({ id }) => id === own.id);
	useEffect(() => {
		if (!asks || asked.current || wire === undefined || person === undefined) return;
		asked.current = true;
		void (async () => {
			const self = await thisDevice(vaultOf(person), deviceName());
			if (self === undefined) return;
			const { keys: _keys, ...device } = self;
			await wire.enter({ device });
		})().catch(() => {
			asked.current = false;
		});
	}, [asks, wire, person]);
	if (talk === undefined) return null;
	return (
		<>
			<RecoverySheet />
			{!talk.me.owner && talk.rows.length > 0 ? <Landing rows={talk.rows} /> : null}
			{talk.rows
				// The host's seal keys, once this browser is one of theirs; the guest's comes into the conversation.
				.filter(({ lacks, host }) => lacks && (!host || own.kind === "in"))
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
	const [start] = useState(() => /^\/(w\/[^/]+\/?)?$/.test(location.pathname));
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
