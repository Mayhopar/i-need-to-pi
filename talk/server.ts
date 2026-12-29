// Who may do what in Talk. Everything here runs on the server, which can read nothing people say: it knows who the two
// people of a conversation are, admits them alone, and passes on what their devices sealed. Whose device is calling, and
// whether it counts, it takes from Pi's sign-ins (devices.ts), never from what a caller says.

import {
	allow,
	arr,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type InviteId,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	sessionOf,
	str,
	type ThingId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	Http,
	makeThing,
	OwnerAccess,
	People,
	PersonsRemoved,
	ServerRuntime,
	SessionAccess,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { deviceId, fromText, random, seal, toText, utf8 } from "./crypto.ts";
import { counting, type Device, enterAbout, isThere } from "./devices.ts";
import { messages } from "./messages.ts";
import { type Box, Contacts, Conversation, ConversationKind, THING_NAME } from "./own.ts";
import { talkPlugin } from "./plugin.ts";
import { CONVERSATIONS_MAX, type Pair, ROWS_MAX, serveStore, TalkStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
/** More than a Pi ever has: people times their browsers. */
const SIGN_INS_MAX = 20_000;

const NOT_YOURS = deny("talk: not your conversation");
const NO_PERSON = deny("talk: for people only");

/** The person calling; nobody else gets this far. */
function personOf(ctx: Call): PersonId {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("talk: for people only");
	return principal.person;
}

/** Whether one of `devices` lacks one of the keys in `boxes`. */
function lacking(boxes: readonly Box[], devices: readonly Device[]) {
	const has = new Set(boxes.map(({ n, device }) => `${n} ${device}`));
	const keys = [...new Set(boxes.map(({ n }) => n))];
	return devices.some(({ id }) => keys.some((n) => !has.has(`${n} ${id}`)));
}

/** What every page's objects share: the sign-ins that have this Pi open, once however many tabs, and those there are. */
const Here = talkPlugin.local("here", {
	version: 1,
	params: {},
	members: { open: arr(str()), signIns: arr(str()) },
});

/** The sign-ins there are now of `persons`, by their id; read anew, since a call may come just as one ended. */
async function signInsOf(persons: readonly string[], ctx: Call): Promise<Map<string, string>> {
	const { rows } = await ctx.get(SignIns, {});
	const found = new Map<string, string>();
	for (const person of persons as readonly PersonId[])
		for (let after: string | undefined, more = person !== ""; more; more = after !== undefined) {
			const page = await rows.ofPersonByLastUse.page({ person }, 500, ctx, after === undefined ? {} : { after });
			for (const { signIn, provider } of page.items) found.set(signIn, provider);
			after = page.next;
		}
	return found;
}

/**
 * The provider a device of `person`'s is judged by. A link from "Sign in another device" is made in any browser of
 * theirs: for the Pi's owner that may be one the machine's link opened, so theirs is worth no more than that one.
 */
async function judgedBy(provider: string, person: PersonId, ctx: Call): Promise<string> {
	if (provider !== "link") return provider;
	const owner = await (await ctx.get(People, {})).owner({}, ctx);
	return owner.person === person ? "owner" : provider;
}

/** Who calls, by which sign-in, and the sign-ins of `persons`: what the store judges a device by. */
async function callerOf(ctx: Call, persons: readonly string[] = [personOf(ctx)]) {
	const principal = ctx.principal;
	if (principal?.kind !== "person" || principal.signIn === undefined) throw forbidden("talk: for a person's sign-in");
	const known = await signInsOf(persons, ctx);
	const { person, signIn } = principal;
	return { caller: { person, signIn, signIns: [...known.keys()] }, provider: known.get(signIn) ?? "" };
}

export default defineFacet((host) => {
	serveStore(host);
	// An object of its own: `Contacts` can't wait for who holds it to go live itself.
	host.serve(Here, (_params, self) => ({
		// Their ids alone: when one was last used changes all the time.
		signIns: self.derive(
			[self.liveQuery(self.get(SignIns, {}).rows.all, {}, { first: SIGN_INS_MAX })],
			([{ rows }]) => rows.map(({ signIn }) => signIn as string).sort(),
		),
		open: self.derive([host.references(Contacts)], ([held]) =>
			[
				...new Set(held.flatMap(({ principal }) => (principal?.kind === "person" ? (principal.signIn ?? []) : []))),
			].sort(),
		),
	}));

	thingServer(host, ConversationKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(TalkStore, {});
			return {
				join: async (ctx) => {
					if (caller.kind !== "person") return null;
					// Only someone the invite let in becomes the contact.
					// So does whoever holds Share at Global: Admin there is Admin of every thing of it.
					const things = await ctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					const above = await things.answerOf(
						{ workspace: pi, thing: pi, callerKey: callerKey(ctx.principal!) },
						ctx,
					);
					if (above?.ticks.includes("share") === true) return null;
					await store.join({ thing, person: caller.person }, ctx);
					return null;
				},
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(TalkStore, {})).drop({ thing }, ctx);
		},
	});

	host.serve(
		Contacts,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("talk: for people only");
			const me = principal.person;
			const store = self.get(TalkStore, {});
			const { owner } = self.get(OwnerAccess, { callerKey: callerKey(principal) });
			const all = self.liveQuery(store.pairs.all, {}, { first: CONVERSATIONS_MAX });
			const mine = self.derive([all], ([{ rows }]) =>
				rows.filter(({ host: by, guest }) => by === me || guest === me),
			);
			const people = self.derive([mine], ([pairs]) => ({
				persons: [
					...new Set([me, ...pairs.flatMap(({ host: by, guest }) => (guest === "" ? [by] : [by, guest]))]),
				].sort() as PersonId[],
			}));
			const names = self.liveQuery(self.get(People, {}).persons.ofIds, people, { first: CONVERSATIONS_MAX * 2 });
			const devices = self.liveQuery(store.devices.of, people, { first: 10_000 });
			const things = self.derive([mine], ([pairs]) => ({ things: pairs.map(({ thing }) => thing) }));
			const boxes = self.liveQuery(store.boxes.of, things, { first: 20_000 });
			const { open: present, signIns } = self.get(Here, {});
			const runtime = self.registry(ServerRuntime);
			/** What a browser has to open to come in as a device, by its sign-in and that device. */
			const secrets = new Map<string, string>();
			const mustOwn = async (thing: ThingId, ctx: Call): Promise<Pair> => {
				const pair = await store.pair({ thing }, ctx);
				if (pair === null || pair.host !== personOf(ctx))
					throw forbidden("talk: not your contact", { message: messages.message("notYours") });
				return pair;
			};
			/** Global, as the person calling holds Share there. */
			const share = async (ctx: Call) => {
				const pi = await (await ctx.get(Things, {})).pi({}, ctx);
				const held = withTicks(await ctx.get(Workspace, { workspace: pi }), "share");
				if (held === undefined)
					throw forbidden("talk: no Share at Global", { message: messages.message("notOwner") });
				return { pi, held };
			};
			const invited = async (thing: ThingId, name: string, ctx: Call) => {
				const { held } = await share(ctx);
				// Admin on this one thing: its one tick is Admin's (own.ts).
				const link = await held.invite({ target: { thing }, role: "admin", uses: 1, note: name }, ctx);
				await store.invited({ thing, invite: link.invite }, ctx);
				return link.url;
			};
			return {
				me: self.derive([names, owner], ([{ rows }, isOwner]) => ({
					person: me,
					name: rows.find(({ person }) => person === me)?.name ?? principal.name,
					owner: isOwner,
				})),
				rows: self.derive([mine, names, devices, boxes, signIns, present], (values) => {
					const [pairs, { rows: called }, { rows: all }, { rows: sealed }, there, here] = values;
					const counted = counting(all, new Set(there));
					const nameOf = (person: string) => called.find((each) => each.person === person)?.name;
					return pairs
						.map((pair) => {
							const byMe = pair.host === me;
							const other = byMe ? pair.guest : pair.host;
							const keys = sealed.filter(({ thing }) => thing === pair.thing).map(({ box }) => box);
							return {
								thing: pair.thing,
								place: pair.place,
								host: byMe,
								name: (other === "" ? undefined : nameOf(other)) ?? pair.name,
								...(other === "" ? {} : { person: other as PersonId }),
								// Not by a browser that waits: anything on the Pi's machine may have opened that.
								here: counted.some(({ person, signIn }) => person === other && here.includes(signIn)),
								unread: byMe ? pair.guestLast > pair.hostSeen : pair.hostLast > pair.guestSeen,
								seen: byMe ? pair.hostSeen : pair.guestSeen,
								lacks: lacking(
									keys,
									counted.filter(({ person }) => person === pair.host || person === pair.guest),
								),
								at: pair.lastAt,
							};
						})
						.sort((a, b) => b.at - a.at || (a.thing < b.thing ? -1 : 1));
				}),
				own: self.derive([devices, signIns], ([{ rows }, ids]) => {
					const there = new Set(ids);
					const own = rows.filter(({ person }) => person === me).sort(byAge);
					const counted = counting(own, there);
					return own.map((device) => {
						const { id, name, at } = device;
						const [counts, isIn] = [counted.includes(device), isThere(device, there)];
						return { id, name, at, there: isIn, counts, asked: isIn && !counts ? device.asked : 0 };
					});
				}),
				add: async (args, ctx) => {
					if (owner.value !== true)
						throw forbidden("talk: only an owner adds contacts", { message: messages.message("notOwner") });
					const person = "person" in args ? args.person : undefined;
					if (person === me) throw invalid("args", "talk: that is you", { message: messages.message("yourself") });
					if (person !== undefined && (await store.between({ a: me, b: person }, ctx)) !== null)
						throw invalid("args", "talk: a contact already", { message: messages.message("known") });
					const things = await ctx.get(Things, {});
					const { pi, held } = await share(ctx);
					const by = { kind: "person", person: me } as const;
					const { thing } = await makeThing(
						things,
						ConversationKind,
						{ workspace: pi, name: THING_NAME, input: {}, by },
						ctx,
					);
					try {
						const name = "invite" in args ? args.invite : "";
						await store.make({ thing, place: pi, host: me, guest: person ?? "", name }, ctx);
						if (person === undefined) return { thing, url: await invited(thing, name, ctx) };
						await held.setRole({ party: { kind: "person", person }, role: "admin", thing }, ctx);
						return { thing };
					} catch (error) {
						// Nobody could open it: not left behind.
						await things
							.remove({ thing }, ctx)
							.catch((why: unknown) => reportError("talk: a contact half made was not removed", why, ctx));
						throw error;
					}
				},
				link: async ({ thing }, ctx) => {
					const pair = await mustOwn(thing, ctx);
					if (pair.guest !== "") throw invalid("args", "talk: joined", { message: messages.message("joined") });
					const { held } = await share(ctx);
					const open = pair.invite === "" ? null : await held.inviteLink({ invite: pair.invite as InviteId }, ctx);
					return { url: open?.url ?? (await invited(thing, pair.name, ctx)) };
				},
				remove: async ({ thing, chats }, ctx) => {
					const pair = await mustOwn(thing, ctx);
					if (pair.guest !== "") {
						const party = { kind: "person", person: pair.guest as PersonId } as const;
						for (const workspace of chats) {
							const chat = withTicks(await ctx.get(Workspace, { workspace }), "share");
							if (chat === undefined) throw forbidden("talk: no Share in that chat");
							await chat.unsetRole({ party }, ctx);
						}
					} else if (pair.invite !== "") {
						const { held } = await share(ctx);
						await held
							.revokeInvite({ invite: pair.invite as InviteId, removePeople: true }, ctx)
							.catch(() => null);
					}
					await (await ctx.get(Things, {})).remove({ thing }, ctx);
					return null;
				},
				enter: async ({ seal: to, name, adds = false, proof }, ctx) => {
					const { caller, provider: by } = await callerOf(ctx);
					const provider = await judgedBy(by, me, ctx);
					const id = await deviceId(to);
					const key = `${caller.signIn} ${id}`;
					const isProven = proof !== undefined && proof === secrets.get(key);
					if (await store.enter({ caller, provider, id, seal: to, name, isProven, adds }, ctx)) {
						secrets.delete(key);
						return null;
					}
					// The same for each who asks until one has shown it: two tabs come in at once.
					const secret = secrets.get(key) ?? toText(random(32));
					secrets.set(key, secret);
					try {
						return toText(await seal(fromText(to), utf8(enterAbout(id)), fromText(secret)));
					} catch {
						secrets.delete(key);
						throw invalid("args", "talk: not a key", { message: messages.message("notKey") });
					}
				},
				ask: async ({ device }, ctx) => store.ask({ caller: (await callerOf(ctx)).caller, device }, ctx),
				allow: async ({ device }, ctx) =>
					store.answer({ caller: (await callerOf(ctx)).caller, device, allow: true }, ctx),
				refuse: async ({ device }, ctx) =>
					store.answer({ caller: (await callerOf(ctx)).caller, device, allow: false }, ctx),
				pass: async ({ chat, text, requestId }, ctx) => {
					const author = ctx.principal;
					if (author?.kind !== "person") throw forbidden("talk: for people only");
					const session = sessionOf(chat);
					// Delivered as the server, which alone the session's control admits: whether they may send is asked first.
					await runtime.value.host.root(async (root) => {
						const access = await root.get(SessionAccess, { session, callerKey: callerKey(author) });
						if (access.answer.value?.ticks.includes("send") !== true)
							throw forbidden("talk: no Send in that chat", { message: messages.message("noSend") });
						const control = await root.get(SessionControl, { session });
						const by = { kind: "person", person: author.person, name: author.name } as const;
						await control.send({ text, author: by, requestId: `talk:${requestId}` }, root);
					}, ctx);
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : NO_PERSON) },
	);

	host.serve(
		Conversation,
		({ thing }, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("talk: for people only");
			const me = principal.person;
			const store = self.get(TalkStore, {});
			const one = self.liveQuery(store.pairs.one, { thing }, { first: 1 });
			const persons = self.derive([one], ([{ rows }]) => ({
				persons: (rows[0] === undefined
					? []
					: [rows[0].host, rows[0].guest].filter((each) => each !== "")) as PersonId[],
			}));
			const names = self.liveQuery(self.get(People, {}).persons.ofIds, persons, { first: 2 });
			const rows = self.liveQuery(store.devices.of, persons, { first: ROWS_MAX * 2 + 2 });
			const { signIns } = self.get(Here, {});
			const devices = self.derive([rows, one, signIns], ([{ rows: all }, { rows: pairs }, there]) => {
				const counted = counting(all, new Set(there));
				return counted.sort(byAge).map(({ id, person, seal }) => ({ id, seal, by: sideOf(person, pairs[0]) }));
			});
			const came = self.derive([rows, one], ([{ rows: all }, { rows: pairs }]) => {
				const since = all.filter((device) => device.since > 0).sort((a, b) => a.since - b.since || byAge(a, b));
				const isFirst = (device: Device) => since.find(({ person }) => person === device.person) === device;
				return since
					.filter((device) => device.since > (pairs[0]?.madeAt ?? 0) && !isFirst(device))
					.map(({ person, name, since: at }) => ({ name, at, by: sideOf(person, pairs[0]) }));
			});
			const boxes = self.liveQuery(store.boxes.of, { things: [thing] }, { first: 10_000 });
			const mustHave = async (ctx: Call): Promise<Pair> => {
				const pair = await store.pair({ thing }, ctx);
				if (pair === null || (pair.host !== me && pair.guest !== me))
					throw forbidden("talk: not your conversation", { message: messages.message("notYours") });
				return pair;
			};
			/** Who calls and who of both is signed in, for a caller who is one of the two. */
			const callerHere = async (ctx: Call) => {
				const { host: by, guest } = await mustHave(ctx);
				return (await callerOf(ctx, [by, guest])).caller;
			};
			return {
				about: self.derive([one, names], ([{ rows }, { rows: called }]) => {
					const pair = rows[0];
					const nameOf = (person: string) => called.find((each) => each.person === person)?.name;
					return {
						host: pair?.host ?? me,
						...(pair === undefined || pair.guest === "" ? {} : { guest: pair.guest as PersonId }),
						names: { host: nameOf(pair?.host ?? "") ?? "", guest: nameOf(pair?.guest ?? "") ?? pair?.name ?? "" },
					};
				}),
				devices,
				came,
				boxes: self.derive([boxes], ([{ rows: all }]) => all.map(({ box }) => box)),
				last: self.derive([one], ([{ rows }]) => rows[0]?.last ?? 0),
				putKey: async ({ n, boxes: sealed }, ctx) => {
					if (sealed.some((box) => box.n !== n)) throw invalid("args", "talk: a key's boxes are of one key");
					return store.putKey({ caller: await callerHere(ctx), thing, n, boxes: sealed }, ctx);
				},
				putBoxes: async ({ boxes: sealed }, ctx) =>
					store.putBoxes({ caller: await callerHere(ctx), thing, boxes: sealed }, ctx),
				say: async (message, ctx) => store.say({ caller: await callerHere(ctx), thing, ...message }, ctx),
				page: async (range, ctx) => {
					await mustHave(ctx);
					return store.page({ thing, ...range }, ctx);
				},
				seen: async ({ seq }, ctx) => {
					const pair = await mustHave(ctx);
					return store.seen({ thing, host: pair.host === me, seq }, ctx);
				},
				putPiece: async (piece, ctx) => {
					await mustHave(ctx);
					return store.putPiece({ thing, ...piece }, ctx);
				},
				getPiece: async (piece, ctx) => {
					await mustHave(ctx);
					const found = await store.getPiece({ thing, ...piece }, ctx);
					if (found === null)
						throw invalid("args", "talk: no such picture", { message: messages.message("gone") });
					return found;
				},
			};
		},
		{
			admit: ({ thing }, principal, self) => {
				if (principal.kind !== "person") return constant(NO_PERSON);
				const one = self.liveQuery(self.get(TalkStore, {}).pairs.one, { thing }, { first: 1 });
				return self.derive([one], ([{ rows }]) =>
					rows[0]?.host === principal.person || rows[0]?.guest === principal.person ? allow({}) : NOT_YOURS,
				);
			},
		},
	);

	contribute(host, talkPlugin.id("host"), (self) => {
		const store = self.get(TalkStore, {});
		const things = self.get(Things, {});
		// A picture is shown from a blob address: bytes this page opened itself.
		self.contribute(Http, { csp: { "img-src": ["blob:"] } });
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			for (const thing of await store.of({ persons: [...persons] }, ctx)) await things.remove({ thing }, ctx);
			await store.forget({ persons: [...persons] }, ctx);
		});
	});
});

const sideOf = (person: string, pair: Pair | undefined): "host" | "guest" => (person === pair?.host ? "host" : "guest");

/** The oldest first. */
const byAge = (a: Pick<Device, "id" | "at">, b: Pick<Device, "id" | "at">) => a.at - b.at || (a.id < b.id ? -1 : 1);
