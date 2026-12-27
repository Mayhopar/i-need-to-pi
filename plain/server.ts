// The plugin on the server: the designs of a chat's folder and each open design's file, for people who may use the machine
// there; the page plain runs on; and the agent tools' switches.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	contribute,
	defineFacet,
	deny,
	type FollowObserver,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, type ExecutionEnv, Http, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeAccess } from "@earendil-works/pi-roam/v1/server/files";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { DesignFile, designsIn, makeDesign, pathOf, Turns } from "./design-files.ts";
import { messages } from "./messages.ts";
import { DESIGNS_FOLDER, Design, Designs, EDITOR_PATH, PLAIN_SWITCHES, PlainToolsKind } from "./own.ts";
import { editorPage } from "./page.ts";
import { plainPlugin } from "./plugin.ts";

/** The agent tools' switches, a value per tools thing. */
const PlainSwitches = plainPlugin.thingValue(PlainToolsKind, "switches", switchesValue(PLAIN_SWITCHES));

const NOT_A_PERSON = deny("plain: designs are opened by people; agents read and write their files");

/** Lets in a person who may use the machine in the session, live: the panel writes files there. */
function admit(
	{ session, machine }: { readonly session: SessionId; readonly machine: MachineId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([placeAccess({ workspace: session, machine }, caller, self)], ([access]) => {
		if (access.kind === "use") return allow({});
		if (access.kind === "read")
			return deny("plain: opening designs needs Use of the machine", messages.message("needsUse"));
		return deny(access.denial.text, access.denial.message);
	});
}

/** Follows `path` on `env`: `read` at once and at every change of it, each answer given to `observer`. */
async function followed<T>(
	env: ExecutionEnv,
	path: string,
	read: (ctx: Context) => Promise<T>,
	observer: FollowObserver<unknown>,
	ctx: Context,
) {
	const failed = (error: unknown) => observer.end({ kind: "failed", error });
	// One after the other, or an older answer could come last; changes during a read are one more read.
	let waiting = false;
	let last: Promise<void> = Promise.resolve();
	const again = () => {
		if (waiting) return;
		waiting = true;
		last = last
			.then(() => {
				waiting = false;
				return read(ctx);
			})
			.then((value) => {
				observer.advance({ kind: "value", value, ops: [["r", value as never]], retired: false }, ctx);
			})
			.catch(failed);
	};
	// The watch before the read: a change between the two is not missed.
	const watching = await env.watch(
		[{ path }],
		(change) => (change.kind === "failed" ? failed(change.error) : again()),
		ctx,
	);
	if (!watching.ok) throw watching.error;
	return { value: await read(ctx), detach: () => void watching.value.stop(ctx) };
}

export default defineFacet((host) => {
	const turns = new Turns();
	serveToolSwitches(host, PlainToolsKind, PLAIN_SWITCHES, PlainSwitches);

	contribute(host, plainPlugin.id("page"), (self) => {
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			// Open to anyone who reaches Pi: it is plain and nothing else, and a frame's address carries no sign-in.
			routes: { [`GET ${EDITOR_PATH}`]: { handler: editorPage(), public: true } },
		});
	});

	host.serve(
		Designs,
		({ session, machine, folder }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const env = (ctx: Context) => envOf(reachMachine(things, keep.value, session, machine, ctx));
			return {
				found: self.follow(async (observer, ctx) => {
					const at = await env(ctx);
					return followed(
						at,
						await pathOf(at, folder, [DESIGNS_FOLDER], ctx),
						(now) => designsIn(at, folder, now),
						observer,
						ctx,
					);
				}),
				make: async ({ name }, ctx) => ({ file: await makeDesign(await env(ctx), folder, name, turns, ctx) }),
			};
		},
		{ admit },
	);

	host.serve(
		Design,
		({ session, machine, folder, file }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const env = (ctx: Context) => envOf(reachMachine(things, keep.value, session, machine, ctx));
			const design = new DesignFile(env, { machine, folder, file }, turns);
			return {
				at: self.follow(async (observer, ctx) => {
					const at = await env(ctx);
					return followed(
						at,
						await pathOf(at, folder, [DESIGNS_FOLDER, file], ctx),
						async (now) => (await design.load(now)).at,
						observer,
						ctx,
					);
				}),
				load: (_args, ctx) => design.load(ctx),
				piece: async ({ upload, text }) => {
					design.piece(upload, text);
					return null;
				},
				save: ({ at, pieces, ...edit }, ctx) => design.save(at, edit, pieces, ctx),
			};
		},
		{ admit },
	);
});

/** The environment of a machine reached, or why there is none. */
async function envOf(reached: Promise<MachineHost | undefined>): Promise<ExecutionEnv> {
	const at = await reached;
	if (at === undefined)
		throw invalid("args", "plain: the machine can’t be reached", { message: messages.message("unreachable") });
	return at.env;
}
