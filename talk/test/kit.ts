// What Talk's tests on a real server share: devices of people, each with a store of its own and the page's own code
// (line.ts), over links signed in as them. `kit` is `null` without Pi Roam and its Node.

import assert from "node:assert/strict";
import type { PersonId, ThingId } from "@earendil-works/pi-roam/v1";
import { type Keys, newKeys } from "../crypto.ts";
import { type Helper, Line, noteAdded, type Vault } from "../line.ts";

export const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("../own.ts"),
	import("../store.ts"),
]).catch(() => null);

type Kit = NonNullable<typeof kit>;
export type Server = Awaited<ReturnType<Kit[1]["testServer"]>>;
export type Person = Awaited<ReturnType<Kit[1]["owner"]>>;
export type Call = Parameters<Parameters<Server["host"]["root"]>[0]>[0];

/** A browser's keeping, in memory. */
export function vault(): Vault & { readonly kept: Map<string, string> } {
	const kept = new Map<string, string>();
	let keys: Promise<Keys> | undefined;
	return {
		kept,
		keys: () => {
			keys ??= newKeys();
			return keys;
		},
		renew: () => {
			keys = newKeys();
			return keys;
		},
		recall: async (name) => kept.get(name),
		remember: async (name, value) => {
			if (value === undefined) kept.delete(name);
			else kept.set(name, value);
		},
	};
}

/** The people of a test on server `t`; `close` lets go of their links. */
export function devicesOn(t: Pick<Server, "host" | "client">) {
	const [v1, testing, server, , own] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	const ends: (() => Promise<void>)[] = [];
	const errors: unknown[] = [];

	/** A link signed in as `who`, open until the test ends. */
	async function linked(who: Person): Promise<Call> {
		const client = await t.client(who, context);
		const opened = Promise.withResolvers<Call>();
		const end = Promise.withResolvers<void>();
		const done = client.root(async (ctx) => {
			opened.resolve(ctx);
			await end.promise;
		}, context);
		ends.push(async () => {
			end.resolve();
			await done.catch(() => {});
		});
		return opened.promise;
	}

	/** A device of `who`'s: its store and its link. */
	async function device(who: Person, name: string) {
		const ctx = await linked(who);
		const kept = vault();
		const contacts = await ctx.get(own.Contacts, {});
		const wire = {
			enter: (args: Parameters<typeof contacts.enter>[0]) => contacts.enter(args, ctx),
			let: (args: Parameters<typeof contacts.let>[0]) => contacts.let(args, ctx),
			takeOut: (args: Parameters<typeof contacts.takeOut>[0]) => contacts.takeOut(args, ctx),
			startOver: (args: Parameters<typeof contacts.startOver>[0]) => contacts.startOver(args, ctx),
		};
		const self = { vault: kept, wire, person: who.person as string, name };
		/** The conversation `thing` as this device has it. */
		const line = async (thing: ThingId, helper?: Helper) => {
			const talk = await ctx.get(own.Conversation, { thing });
			const states = [talk.about, talk.devices, talk.boxes, talk.last] as const;
			const made = new Line({
				...{ thing, me: who.person, name, vault: kept, helper },
				wire: {
					enter: (args) => talk.enter(args, ctx),
					let: (args) => talk.let(args, ctx),
					takeOut: (args) => talk.takeOut(args, ctx),
					refuse: (args) => talk.refuse(args, ctx),
					putKey: (args) => talk.putKey(args, ctx),
					putBoxes: (args) => talk.putBoxes(args, ctx),
					say: (args) => talk.say(args, ctx),
					page: (args) => talk.page(args, ctx),
					putPiece: (args) => talk.putPiece(args, ctx),
					getPiece: (args) => talk.getPiece(args, ctx),
				},
				onError: (error) => errors.push(error),
				// Whoever was allowed says so, as they would after comparing the numbers.
				onChange: () => {
					if (made.state.kind === "confirm") void made.confirm();
				},
			});
			const see = () => {
				const [about, devices, boxes, last] = states.map((state) => state.value) as [
					typeof talk.about.value,
					typeof talk.devices.value,
					typeof talk.boxes.value,
					typeof talk.last.value,
				];
				if (about && devices && boxes && last !== undefined) made.see({ about, devices, boxes, last });
			};
			for (const state of states) (await state.watch(ctx)).start(async () => see());
			see();
			ends.push(async () => made.close());
			return made;
		};
		/** Adds a contact, as the page's sheet does. */
		const add = async (args: Parameters<typeof contacts.add>[0]) => {
			const added = await contacts.add(args, ctx);
			await noteAdded(kept, added.thing);
			return added;
		};
		return { ctx, contacts, vault: kept, wire, self, line, who, add };
	}
	type Owned = Awaited<ReturnType<typeof device>>;

	/** Opens the link `url` as a newcomer named `name`, as the invite's page does. */
	async function joins(url: string, name: string): Promise<Person> {
		const secret = url.slice(url.search(/[#/][^#/]*$/) + 1);
		return t.host.root(async (ctx) => {
			const people = await ctx.get(server.People, {});
			const done = await people.redeemInvite({ link: secret, name }, ctx);
			assert.equal(done.kind, "made", JSON.stringify(done));
			return { kind: "person", person: (done as { person: PersonId }).person, name } as Person;
		}, context);
	}
	const pi = () => t.host.root(async (ctx) => (await ctx.get(server.Things, {})).pi({}, ctx), context);
	const enters = async (who: Owned, thing: ThingId) => {
		const door = await who.ctx.get(own.ConversationKind.contract, { workspace: await pi(), thing });
		await v1.until(door.state, () => door.join !== undefined, testing.within("the door", who.ctx));
		await door.join!(who.ctx);
	};

	const close = async () => {
		for (const end of ends.splice(0).reverse()) await end();
	};
	return { linked, device, joins, pi, enters, errors, close };
}
export type Owned = Awaited<ReturnType<ReturnType<typeof devicesOn>["device"]>>;
