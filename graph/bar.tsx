// The graph's door, with no button of its own: the launcher beside a session's chat lists the graph as an app, and a
// person who pins it there gets its button in the title bar (Framelift draws both; web.tsx says how the pane offers
// itself). What stays here is the full-screen graph's way in and out, which that button uses on a page with no
// session, and the command "Agent Graph: Open or close": while a session shows in Coding it opens the graph's pane on
// the right of its chat, and closes it while it shows; with no session on the page (Home, Settings, Coding's start) it
// opens the full-screen Agent Graph app, and from there goes back to where the person was, in place of the graph's
// history entry, as the gear at the rail's foot leaves Settings. Mounted for the page's life (`pageHold`).

import { homePath, navigate, redirect, useCommand } from "@earendil-works/pi-roam/v1/web";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { useSyncExternalStore } from "react";
import { wayBack } from "./back.ts";
import { ToggleCommand } from "./commands.ts";
import { doorDoes, sides } from "./door.ts";
import { GraphApp } from "./own.web.ts";

/** Where the way back is kept: the tab's own storage. */
const KEY = "local.graph.back";

function remembered(): string | null {
	try {
		return sessionStorage.getItem(KEY);
	} catch {
		return null;
	}
}

function remember(address: string | null): void {
	try {
		if (address === null) sessionStorage.removeItem(KEY);
		else sessionStorage.setItem(KEY, address);
	} catch {
		// No storage (a private window that refuses it): the way back is home.
	}
}

/** Opens the full-screen graph, remembering the page left for it. */
export function openWhole(): void {
	remember(`${location.pathname}${location.search}`);
	navigate(homePath([], GraphApp));
}

/** Leaves the full-screen graph for the page it was opened from (home where none is remembered), in its place. */
export function leaveWhole(): void {
	const back = wayBack(remembered(), GraphApp);
	remember(null);
	redirect(back);
}

/** Handles the command (see the file's head); draws nothing. */
export function GraphDoor() {
	const inGraph = useDrawingApp() === GraphApp;
	const at = { inGraph, ...useSyncExternalStore(sides.subscribe, sides.now, sides.now) };
	useCommand(ToggleCommand, () => {
		switch (doorDoes(at)) {
			case "open":
				return sides.open();
			case "close":
				return sides.close();
			case "back":
				return leaveWhole();
			case "app":
				return openWhole();
		}
	});
	return null;
}
