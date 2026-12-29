// The agent chats a person can share or write in, the last active first.

import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";

export type Chat = { readonly workspace: WorkspaceId; readonly name: string; readonly place: string | undefined };

/** The chats where the person may do `what`: `share` is Admin's, `send` Participant's. */
export function useChats(what: "share" | "send"): readonly Chat[] | undefined {
	const places = useRolePlaces(PI_WORKSPACE, {});
	const rows = places.kind === "ready" ? places.rows : undefined;
	return useMemo(
		() =>
			rows
				?.filter(
					({ kind, role }) =>
						kind === SessionWorkspace.name && role !== "viewer" && (what === "send" || role === "admin"),
				)
				.sort((a, b) => (b.activity?.touchedAt ?? 0) - (a.activity?.touchedAt ?? 0))
				.map(({ workspace, name, path }) => ({
					...{ workspace, name },
					// The project it is in; none for a chat in Global.
					place: path.length > 2 ? path.at(-2)?.name : undefined,
				})),
		[rows, what],
	);
}
