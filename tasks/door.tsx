// The rail's Tasks row while a session shows: a press opens the board beside the chat, not in its place. Pi's rail
// links a thing of Global to its own screen and gives a plugin no say in what a row's press does, so this listens for
// that one press (door.ts says which) before the link takes it, and opens the board's pane in the session's area
// instead. It is the side entry's `commands` part: Coding mounts it, drawing nothing, exactly while a session with a
// side area shows, and hands it the area's opener. With no session showing nothing listens, and the row opens the
// board in the main area as any thing's row does.

import { idOf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useThings } from "@earendil-works/pi-roam/v1/web";
import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { opensBeside } from "./door.ts";
import { TasksKind } from "./own.ts";

/** Which of Global's things the board's door is: only that kind's rows are asked for. */
const DOORS = { kind: TasksKind, from: "here" } as const;

/** Listens while mounted (see the file's head). */
export function RailDoor({ open }: SideCommandsProps<undefined>) {
	const listed = useThings(PI_WORKSPACE, DOORS);
	const thing = listed.kind === "ready" ? listed.rows.map((row) => idOf(TasksKind, row)).find(Boolean) : undefined;
	useEffect(() => {
		if (thing === undefined) return;
		const onClick = (event: MouseEvent) => {
			if (event.defaultPrevented || !(event.target instanceof Element)) return;
			const link = event.target.closest("a[data-coding-thing]");
			if (link === null || !opensBeside(link.getAttribute("href") ?? "", thing, event)) return;
			// Before the page's own handling of the link, which would leave the session.
			event.preventDefault();
			event.stopPropagation();
			open();
		};
		window.addEventListener("click", onClick, true);
		return () => window.removeEventListener("click", onClick, true);
	}, [thing, open]);
	return null;
}
