// What Talk's tests on a real server share: devices of people, each with a store of its own and the page's own code
// (line.ts), over links signed in as them. `kit` is `null` without Pi Roam and its Node.

import assert from "node:assert/strict";
import type { PersonId, PiRoamPrincipal, SignInId, ThingId } from "@earendil-works/pi-roam/v1";
import { newKeys } from "../crypto.ts";
import { enter, Line, thisDevice, type Vault } from "../line.ts";

export const kit = await Promise.all([
	import("@earendil-works/pi-roam/v1"),
	import("@earendil-works/pi-roam/v1/testing"),
	import("@earendil-works/pi-roam/v1/server"),
	import("@earendil-works/pi-roam/v1/sessions"),
	import("../own.ts"),
	import("../store.ts"),
	import("@earendil-works/pi-roam/v1/server/sign-in"),
	import("@earendil-works/pi-roam/v1/sign-in"),
]).catch(() => null);

type Kit = NonNullable<typeof kit>;
export type Server = Awaited<ReturnType<Kit[1]["testServer"]>>;
export type Person = Awaited<ReturnType<Kit[1]["owner"]>>;
export type Call = Parameters<Parameters<Server["host"]["root"]>[0]>[0];

/** A browser's keeping, in memory. */
export function vault(): Vault {
	let keys: Promise<CryptoKeyPair> | undefined;
	return {
		keys: () => {
			keys ??= newKeys();
			return keys;
		},
	};
}

/** What a line says, a word for each message it can't show. */
export const texts = (line: Line) => line.state.messages.map(({ kind, text }) => (kind === "read" ? text : kind));

/** The people of a test on server `t`; `close` lets go of their links. */
export function devicesOn(t: Pick<Server, "host" | "client" | "port">) {
	const [v1, testing, server, , own, , signing] = kit!;
	const context = v1.BACKGROUND_CONTEXT;
	const ends: (() => Promise<void>)[] = [];
	const errors: unknown[] = [];

	/** A sign-in of Pi's own for `who`: by the account ("radius"), or by a link from the machine ("owner"). */
	const signsIn = (who: Person, provider: string) =>
		t.host.root(async (ctx) => {
			const { person, name } = who;
			const identity = { provider, subject: person, label: "a test's", kind: "browser" } as const;
			return (await ctx.get(signing.SignIns, {})).issue({ person, name, ...identity }, ctx);
		}, context);
	/** Ends a sign-in, as Pi's settings do. */
	const endsSignIn = (who: Person, signIn: string) =>
		t.host.root(async (ctx) => {
			const args = { person: who.person, signIn: signIn as SignInId };
			assert.equal(await (await ctx.get(signing.SignIns, {})).revoke(args, ctx), true);
		}, context);

	/** A client signed in with `token`, as a page is. */
	async function clientOf(token: string) {
		const client = v1.createHost<PiRoamPrincipal>({ onError: () => {} });
		const protocols = [v1.LINK_PROTOCOL, `${v1.TOKEN_PROTOCOL}${token}`];
		const socket = new WebSocket(`ws://127.0.0.1:${t.port}/chord`, protocols);
		client.connect(v1.webSocketLink(socket), { principal: { kind: "server" } }, context);
		await client.load([], context);
		ends.push(() => client.close(context));
		return client;
	}

	/** A link signed in as `who`, open until the test ends; with `token`, by that sign-in of Pi's. */
	async function linked(who: Person, token?: string): Promise<Call> {
		const client = token === undefined ? await t.client(who, context) : await clientOf(token);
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

	/**
	 * A device of `who`'s, in their list: its store and its link. Without `provider` its sign-in is one Pi doesn't know:
	 * it counts as the person's first, or once allowed. `kept`: the store of a browser that signs in anew. `adds`: the
	 * person is adding a contact on it.
	 */
	async function device(who: Person, name: string, provider?: string, kept = vault(), adds = provider === undefined) {
		const issued = provider === undefined ? undefined : await signsIn(who, provider);
		return { ...(await deviceBy(who, name, issued?.token, kept, adds)), signIn: issued?.signIn };
	}
	/** The same, by the sign-in `token` is of. */
	async function deviceBy(who: Person, name: string, token: string | undefined, kept = vault(), adds = false) {
		const ctx = await linked(who, token);
		const contacts = await ctx.get(own.Contacts, {});
		const { id, seal } = (await thisDevice(kept))!;
		await enter(kept, name, (args) => contacts.enter({ ...args, adds }, ctx));
		/** The conversation `thing` as this device has it. */
		const line = async (thing: ThingId) => {
			const talk = await ctx.get(own.Conversation, { thing });
			const states = [talk.about, talk.devices, talk.came, talk.boxes, talk.last] as const;
			const made = new Line({
				...{ thing, me: who.person, vault: kept },
				wire: {
					putKey: (args) => talk.putKey(args, ctx),
					putBoxes: (args) => talk.putBoxes(args, ctx),
					say: (args) => talk.say(args, ctx),
					page: (args) => talk.page(args, ctx),
					putPiece: (args) => talk.putPiece(args, ctx),
					getPiece: (args) => talk.getPiece(args, ctx),
				},
				onError: (error) => errors.push(error),
			});
			const see = () => {
				const [about, devices, came, boxes, last] = states.map((state) => state.value) as [
					typeof talk.about.value,
					typeof talk.devices.value,
					typeof talk.came.value,
					typeof talk.boxes.value,
					typeof talk.last.value,
				];
				if (about && devices && came && boxes && last !== undefined)
					made.see({ about, devices, came, boxes, last });
			};
			for (const state of states) (await state.watch(ctx)).start(async () => see());
			see();
			ends.push(async () => made.close());
			return made;
		};
		const add = (args: Parameters<typeof contacts.add>[0]) => contacts.add(args, ctx);
		return { ctx, contacts, id, seal, line, who, add, vault: kept };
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
	return { linked, device, deviceBy, joins, pi, enters, signsIn, endsSignIn, errors, close };
}
export type Owned = Awaited<ReturnType<ReturnType<typeof devicesOn>["device"]>>;
