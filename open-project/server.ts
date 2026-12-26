// Opens a project for a person: the folder window on the Mac Pi runs on, then the project that has the folder picked,
// else a new one, made as that person.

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
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { admitOwner, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { pickFolder, projectName } from "./folder-window.ts";
import { FolderWindow } from "./own.ts";

export default defineFacet((host) => {
	/** The window open now, for the whole Pi: it stands on the one screen. */
	let open: AbortController | undefined;
	host.serve(
		FolderWindow,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				open: async ({ workspace }, ctx) => {
					const { principal, admittedOrigin } = ctx;
					if (principal?.kind !== "person") throw forbidden("open-project: only a person opens a project");
					// A page elsewhere (a phone, a relay) would open the window on a screen its reader doesn't see.
					if (
						process.platform !== "darwin" ||
						admittedOrigin === undefined ||
						!isLoopback(new URL(admittedOrigin))
					)
						return { kind: "noWindow" };
					open?.abort();
					const mine = new AbortController();
					open = mine;
					const picked = await pickFolder(AbortSignal.any([mine.signal, ...signalOf(ctx)]));
					if (open === mine) open = undefined;
					if (picked.kind === "cancelled") return picked;
					if (picked.kind === "failed") {
						reportError("open-project: the folder window did not open", picked.error, ctx);
						return { kind: "noWindow" };
					}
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
			};
		},
		{ admit: admitOwner },
	);
});

const signalOf = ({ abortSignal }: Context): readonly AbortSignal[] => (abortSignal === undefined ? [] : [abortSignal]);

/** The first project the caller sees whose sessions start in `folder` on this device, if any. */
async function projectAt(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	folder: string,
	ctx: Ctx<PiRoamPrincipal>,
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
		const device = (await root.get(OneThing, { kind: ThisDevice.name })).thing.value;
		const folders = await Promise.all(rows.map(async (row) => (await nearestDefaults(row.workspace, root)).location));
		return rows.find((_row, at) => {
			const location = folders[at];
			return (
				location?.kind === "folder" && location.location.machine === device && location.location.folder === folder
			);
		})?.workspace;
	}, ctx);
}
