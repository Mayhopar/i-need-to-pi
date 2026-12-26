// The folder window's two answers, for a person: a project (the one that has the folder picked, else a new one, made
// as that person), or the folder itself, placed as Pi places a chat's.

import {
	type Ctx,
	defineFacet,
	forbidden,
	type Host,
	isLoopback,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RolePlaces,
	reportError,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { pickFolder, projectName } from "./folder-window.ts";
import { FolderWindow } from "./own.ts";

type RoamCtx = Ctx<PiRoamPrincipal>;

export default defineFacet((host) => {
	/** Closes the window shown last, for the whole Pi: there is one screen, so one window. */
	let last = new AbortController();
	/** Shows the window to the caller, in place of the one open. */
	const show = async (ctx: RoamCtx) => {
		const { admittedOrigin } = ctx;
		// A page elsewhere (a phone, a relay) would open the window on a screen its reader doesn't see.
		if (process.platform !== "darwin" || admittedOrigin === undefined || !isLoopback(new URL(admittedOrigin)))
			return { kind: "noWindow" } as const;
		last.abort();
		last = new AbortController();
		const picked = await pickFolder(withAbortSignal(last.signal, ctx));
		if (picked.kind !== "failed") return picked;
		reportError("open-project: the folder window did not open", picked.error, ctx);
		return { kind: "noWindow" } as const;
	};
	host.serve(
		FolderWindow,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const device = self.get(OneThing, { kind: ThisDevice.name });
			// This device's one thing implements the machine interface.
			const thisDevice = () => device.thing.value as MachineId;
			return {
				open: async ({ workspace }, ctx) => {
					const { principal } = ctx;
					if (principal?.kind !== "person") throw forbidden("open-project: only a person opens a project");
					const picked = await show(ctx);
					if (picked.kind !== "folder") return picked;
					const location = await placedLocation(workspace, { machine: thisDevice(), folder: picked.path }, ctx);
					const found = await projectAt(runtime.value.host, location, ctx);
					if (found !== undefined) return { kind: "workspace", workspace: found };
					const made = await makeWorkspace(
						await ctx.get(Things, {}),
						Project,
						{
							workspace,
							name: projectName(location.folder),
							input: location,
							by: { kind: "person", person: principal.person },
						},
						ctx,
					);
					return { kind: "workspace", workspace: made.workspace };
				},
				pick: async ({ workspace, at }, ctx) => {
					const machine = thisDevice();
					if (at !== null && at !== machine) return { kind: "noWindow" };
					const picked = await show(ctx);
					if (picked.kind !== "folder") return picked;
					return {
						kind: "folder",
						location: await placedLocation(workspace, { machine, folder: picked.path }, ctx),
					};
				},
			};
		},
		{ admit: admitOwner },
	);
});

/** The first project the caller sees whose sessions start at `location`, if any. */
async function projectAt(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	{ machine, folder }: Location,
	ctx: RoamCtx,
): Promise<WorkspaceId | undefined> {
	const places = await ctx.get(RolePlaces, {
		under: PI_WORKSPACE,
		kind: Project.name,
		containers: false,
		makes: "",
		activity: false,
	});
	const { rows } = await until(places.list, () => true, ctx);
	return host.root(async (root) => {
		const starts = await Promise.all(rows.map(async (row) => (await nearestDefaults(row.workspace, root)).location));
		const at = starts.findIndex(
			(start) => start?.kind === "folder" && start.location.machine === machine && start.location.folder === folder,
		);
		return rows[at]?.workspace;
	}, ctx);
}
