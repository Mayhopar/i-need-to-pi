// The folder window's two answers, for a person: a project (the one that has the folder picked, else a new one, made
// as that person), or the folder itself, placed as Pi places a chat's.

import { realpath } from "node:fs/promises";
import {
	type Context,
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
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { admitOwner, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { type Picked, pickFolder, projectName } from "./folder-window.ts";
import { FolderWindow } from "./own.ts";

type RoamCtx = Ctx<PiRoamPrincipal>;

export default defineFacet((host) => {
	/** The window open now, for the whole Pi: it stands on the one screen. */
	let open: AbortController | undefined;
	/** Shows the window to the caller, in place of the one open. */
	const show = async (ctx: RoamCtx): Promise<Exclude<Picked, { kind: "failed" }> | { readonly kind: "noWindow" }> => {
		const { admittedOrigin } = ctx;
		// A page elsewhere (a phone, a relay) would open the window on a screen its reader doesn't see.
		if (process.platform !== "darwin" || admittedOrigin === undefined || !isLoopback(new URL(admittedOrigin)))
			return { kind: "noWindow" };
		open?.abort();
		const mine = new AbortController();
		open = mine;
		const picked = await pickFolder(AbortSignal.any([mine.signal, ...signalOf(ctx)]));
		if (open === mine) open = undefined;
		if (picked.kind !== "failed") return picked;
		reportError("open-project: the folder window did not open", picked.error, ctx);
		return { kind: "noWindow" };
	};
	host.serve(
		FolderWindow,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				open: async ({ workspace }, ctx) => {
					const { principal } = ctx;
					if (principal?.kind !== "person") throw forbidden("open-project: only a person opens a project");
					const picked = await show(ctx);
					if (picked.kind !== "folder") return picked;
					// As Pi stores a project's folder: links followed, spelled as the disk spells it. One that can't be read
					// goes on as it is, for the make to refuse in Pi's words.
					const folder = await realpath(picked.path).catch(() => picked.path);
					const found = await projectAt(runtime.value.host, folder, ctx);
					if (found !== undefined) return { kind: "project", workspace: found };
					const made = await makeWorkspace(
						await ctx.get(Things, {}),
						Project,
						{
							workspace,
							name: projectName(folder),
							input: { folder },
							by: { kind: "person", person: principal.person },
						},
						ctx,
					);
					return { kind: "project", workspace: made.workspace };
				},
				pick: async ({ workspace, at }, ctx) => {
					const machine = await thisDevice(runtime.value.host, ctx);
					if (at !== null && at !== machine) return { kind: "noWindow" };
					const picked = await show(ctx);
					if (picked.kind !== "folder") return picked;
					const files = await ctx.get(Files, { workspace, machine });
					return {
						kind: "folder",
						location: { machine, folder: await files.folder({ path: picked.path }, ctx) },
					};
				},
			};
		},
		{ admit: admitOwner },
	);
});

const signalOf = ({ abortSignal }: Context): readonly AbortSignal[] => (abortSignal === undefined ? [] : [abortSignal]);

/** The machine Pi runs on. */
const thisDevice = (host: Pick<Host<PiRoamPrincipal>, "root">, ctx: RoamCtx) =>
	// This device's one thing implements the machine interface.
	host.root(async (root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId, ctx);

/** The first project the caller sees whose sessions start in `folder` on this device, if any. */
async function projectAt(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	folder: string,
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
	const device = await thisDevice(host, ctx);
	return host.root(async (root) => {
		const folders = await Promise.all(rows.map(async (row) => (await nearestDefaults(row.workspace, root)).location));
		return rows.find((_row, at) => {
			const location = folders[at];
			return (
				location?.kind === "folder" && location.location.machine === device && location.location.folder === folder
			);
		})?.workspace;
	}, ctx);
}
