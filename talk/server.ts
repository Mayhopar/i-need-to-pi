// Who may do what in Talk. Everything here runs on the server, which can read nothing people say: it knows who the two
// people of a conversation are, admits them alone, and passes on what their devices sealed and signed. It refuses a
// device that is not in as the one that lets another in, writes or makes a key; whether the signatures hold, the
// devices check themselves (devices.ts, line.ts).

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
	PersonId,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type Static,
	sessionOf,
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
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { checked } from "./crypto.ts";
import {
	boxStatement,
	type Device,
	guestDevices,
	guestList,
	hostDevices,
	hostList,
	lettingIn,
	type Standing,
	takingOut,
} from "./devices.ts";
import { messages } from "./messages.ts";
import {
	type Box,
	Contacts,
	Conversation,
	ConversationKind,
	type DeviceRow,
	type NewDevice,
	THING_NAME,
} from "./own.ts";
import { talkPlugin } from "./plugin.ts";
import { CONVERSATIONS_MAX, type Pair, serveStore, TalkStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Row = Static<typeof DeviceRow>;
type Marking = { readonly device: string; readonly by: string; readonly signature: string };

const NOT_YOURS = deny("talk: not your conversation");
const NO_PERSON = deny("talk: for people only");

/** The person calling; nobody else gets this far. */
function personOf(ctx: Call): PersonId {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("talk: for people only");
	return principal.person;
}

const rowOf = ({ id, sign, seal, name, kind, root }: Static<typeof NewDevice>): Row => ({
	...{ id, sign, seal, name, kind, ...(root === undefined ? {} : { root }) },
	at: Date.now(),
});

const notIn = () => forbidden("talk: this device is not let in", { message: messages.message("notIn") });

/** The device of that name that is one of `standing`'s; refused for another. */
function mustBeIn(standing: Standing, device: string): Device {
	const found = standing.in.find(({ id }) => id === device);
	if (found === undefined) throw notIn();
	return found;
}

/** Refuses what `by` did not sign: the devices check it too, and would go by nothing it says. */
async function mustSign(by: Device, statement: string, signature: string): Promise<void> {
	if (!(await checked(by, statement, signature))) throw invalid("args", "talk: the signature does not hold");
}

/** Marks device `device` of `list` as let in or taken out by `by`, which has to be in and to have signed it. */
async function markDevice(
	store: Pick<Reference<typeof TalkStore>, "listed" | "mark">,
	list: string,
	inside: Standing,
	{ device, by, signature }: { device: string; by: string; signature: string },
	as: "letIn" | "takenOut",
	ctx: Call,
): Promise<null> {
	const signer = mustBeIn(inside, by);
	const row = (await store.listed({ list }, ctx)).find(({ id }) => id === device);
	if (row === undefined) throw invalid("args", "talk: no such device in this list");
	await mustSign(signer, (as === "letIn" ? lettingIn : takingOut)(list, row), signature);
	return store.mark({ list, device, [as]: { by, signature } }, ctx);
}

/** Whether a device of `standing`s lacks one of the keys in `boxes`. */
function lacking(boxes: readonly Box[], ...standings: readonly { readonly in: readonly Pick<Device, "id">[] }[]) {
	const has = new Set(boxes.map(({ n, device }) => `${n} ${device}`));
	const keys = new Set(boxes.map(({ n }) => n));
	return standings.some((standing) => standing.in.some(({ id }) => [...keys].some((n) => !has.has(`${n} ${id}`))));
}

/** The devices that are in by their rows, unchecked: what the sidebar goes by. */
const claimed = (rows: readonly Row[]) => ({
	in: rows.filter(
		(row, at) => row.takenOut === undefined && row.refused !== true && (row.letIn !== undefined || at === 0),
	),
});

/** The people who have this Pi open: everyone holding `Contacts`, once however many tabs. */
const Here = talkPlugin.local("here", { version: 1, params: {}, members: { people: arr(PersonId) } });

export default defineFacet((host) => {
	serveStore(host);
	// An object of its own: `Contacts` can't wait for who holds it to go live itself.
	host.serve(Here, (_params, self) => ({
		people: self.derive([host.references(Contacts)], ([held]) =>
			[...new Set(held.flatMap(({ principal }) => (principal?.kind === "person" ? [principal.person] : [])))].sort(),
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
			const lists = self.derive([mine], ([pairs]) => ({
				lists: [hostList(me), ...pairs.map(({ thing }) => guestList(thing))],
			}));
			const devices = self.liveQuery(store.devices.of, lists, { first: 10_000 });
			const hosted = self.derive([mine], ([pairs]) => ({
				things: pairs.filter((pair) => pair.host === me).map(({ thing }) => thing),
			}));
			const boxes = self.liveQuery(store.boxes.of, hosted, { first: 20_000 });
			const own = self.derive([devices], ([{ rows }]) => listOf(rows, hostList(me)));
			const present = self.get(Here, {}).people;
			const runtime = self.registry(ServerRuntime);
			const mustOwn = async (thing: ThingId, ctx: Call): Promise<Pair> => {
				const pair = await store.pair({ thing }, ctx);
				if (pair === null || pair.host !== personOf(ctx))
					throw forbidden("talk: not your contact", { message: messages.message("notYours") });
				return pair;
			};
			/** The person's own devices as they stand by their signatures. */
			const standing = async (ctx: Call) => hostDevices(me, await store.listed({ list: hostList(me) }, ctx), {});
			const marked = async (args: Marking, as: "letIn" | "takenOut", ctx: Call) =>
				markDevice(store, hostList(me), await standing(ctx), args, as, ctx);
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
				rows: self.derive([mine, names, devices, boxes, own, present], (values) => {
					const [pairs, { rows: called }, { rows: listed }, { rows: sealed }, mineIn, here] = values;
					const nameOf = (person: string) => called.find((each) => each.person === person)?.name;
					return pairs
						.map((pair) => {
							const byMe = pair.host === me;
							const other = byMe ? pair.guest : pair.host;
							const theirs = listOf(listed, guestList(pair.thing));
							const keys = sealed.filter(({ thing }) => thing === pair.thing).map(({ box }) => box);
							return {
								thing: pair.thing,
								place: pair.place,
								host: byMe,
								name: (other === "" ? undefined : nameOf(other)) ?? pair.name,
								...(other === "" ? {} : { person: other as PersonId }),
								here: other !== "" && here.includes(other as PersonId),
								unread: byMe ? pair.guestLast > pair.hostSeen : pair.hostLast > pair.guestSeen,
								// Also one that a device of a list before this one let in: the host started over.
								waiting: !byMe
									? 0
									: theirs.filter(
											({ letIn, refused, takenOut }) =>
												refused !== true &&
												takenOut === undefined &&
												!mineIn.some(({ id }) => id === letIn?.by),
										).length,
								lacks: byMe ? lacking(keys, claimed(mineIn), claimed(theirs)) : theirs.length === 0,
								at: pair.lastAt,
							};
						})
						.sort((a, b) => b.at - a.at || (a.thing < b.thing ? -1 : 1));
				}),
				own,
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
				enter: async ({ device, letIn }, ctx) => {
					const row = { ...rowOf(device), ...(letIn === undefined ? {} : { letIn }) };
					// The recovery code's pair is let in as it is made, by a device that is in; a browser asks.
					if (letIn !== undefined)
						await mustSign(
							mustBeIn(await standing(ctx), letIn.by),
							lettingIn(hostList(me), row),
							letIn.signature,
						);
					else if (row.kind === "code") throw notIn();
					await store.enter({ list: hostList(me), row }, ctx);
					return null;
				},
				let: (args, ctx) => marked(args, "letIn", ctx),
				takeOut: (args, ctx) => marked(args, "takenOut", ctx),
				refuse: async ({ device }, ctx) => {
					// Only one that asks: a device that is in is taken out by a signature.
					if (!(await standing(ctx)).waiting.some(({ id }) => id === device)) throw notIn();
					return store.mark({ list: hostList(me), device, refused: true }, ctx);
				},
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
				startOver: async ({ device }, ctx) => {
					await store.enter({ list: hostList(me), row: { ...rowOf(device), kind: "browser" }, only: true }, ctx);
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
			const lists = self.derive([one], ([{ rows }]) => ({
				lists: rows[0] === undefined ? [] : [hostList(rows[0].host), guestList(thing)],
			}));
			const devices = self.liveQuery(store.devices.of, lists, { first: 200 });
			const boxes = self.liveQuery(store.boxes.of, { things: [thing] }, { first: 10_000 });
			const mustHave = async (ctx: Call): Promise<Pair> => {
				const pair = await store.pair({ thing }, ctx);
				if (pair === null || (pair.host !== me && pair.guest !== me))
					throw forbidden("talk: not your conversation", { message: messages.message("notYours") });
				return pair;
			};
			const mustHost = async (ctx: Call): Promise<Pair> => {
				const pair = await mustHave(ctx);
				if (pair.host !== me)
					throw forbidden("talk: the other lets devices in", { message: messages.message("notYours") });
				return pair;
			};
			const standings = async ({ host: by }: Pair, ctx: Call) => {
				const own = await hostDevices(by, await store.listed({ list: hostList(by) }, ctx), {});
				const rows = await store.listed({ list: guestList(thing) }, ctx);
				return { own, guest: await guestDevices(thing, rows, own, {}, "any") };
			};
			/** The caller's own device of that name, which has to be in. */
			const mustBeMine = async (pair: Pair, device: string, ctx: Call): Promise<Device> => {
				const { own, guest } = await standings(pair, ctx);
				return mustBeIn(pair.host === me ? own : guest, device);
			};
			const marked = async (args: Marking, as: "letIn" | "takenOut", ctx: Call) =>
				markDevice(store, guestList(thing), (await standings(await mustHost(ctx), ctx)).own, args, as, ctx);
			/** Refuses boxes the caller's own device did not sign. */
			const mustSeal = async (pair: Pair, sealed: readonly Box[], ctx: Call) => {
				const by = sealed[0]!.by;
				if (sealed.some((box) => box.by !== by)) throw invalid("args", "talk: one device seals the keys of a call");
				const signer = await mustBeMine(pair, by, ctx);
				for (const box of sealed) await mustSign(signer, boxStatement(thing, box), box.signature);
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
				devices: self.derive([devices, one], ([{ rows }, { rows: pair }]) => ({
					host: listOf(rows, hostList(pair[0]?.host ?? "")),
					guest: listOf(rows, guestList(thing)),
				})),
				boxes: self.derive([boxes], ([{ rows }]) => rows.map(({ box }) => box)),
				last: self.derive([one], ([{ rows }]) => rows[0]?.last ?? 0),
				enter: async ({ device }, ctx) => {
					const pair = await mustHave(ctx);
					// The host's devices are in a list of their own (`Contacts.enter`).
					if (pair.guest !== me || device.kind !== "browser") throw notIn();
					await store.enter({ list: guestList(thing), row: rowOf(device) }, ctx);
					return null;
				},
				let: (args, ctx) => marked(args, "letIn", ctx),
				takeOut: (args, ctx) => marked(args, "takenOut", ctx),
				refuse: async ({ device }, ctx) => {
					const { guest } = await standings(await mustHost(ctx), ctx);
					if (!guest.waiting.some(({ id }) => id === device)) throw notIn();
					return store.mark({ list: guestList(thing), device, refused: true }, ctx);
				},
				putKey: async ({ n, boxes: sealed }, ctx) => {
					const pair = await mustHave(ctx);
					if (sealed.some((box) => box.n !== n)) throw invalid("args", "talk: a key's boxes are of one key");
					await mustSeal(pair, sealed, ctx);
					return store.putKey({ thing, n, boxes: sealed }, ctx);
				},
				putBoxes: async ({ boxes: sealed }, ctx) => {
					const pair = await mustHave(ctx);
					await mustSeal(pair, sealed, ctx);
					return store.putBoxes({ thing, boxes: sealed }, ctx);
				},
				say: async (message, ctx) => {
					const pair = await mustHave(ctx);
					await mustBeMine(pair, message.device, ctx);
					return store.say({ thing, host: pair.host === me, ...message }, ctx);
				},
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
			await store.forget({ lists: persons.map(hostList) }, ctx);
		});
	});
});

/** The rows of `list`, the oldest first. */
const listOf = (rows: readonly { readonly list: string; readonly row: Row }[], list: string): Row[] =>
	rows
		.filter((each) => each.list === list)
		.map(({ row }) => row)
		.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
