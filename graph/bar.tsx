// The graph's door: a button in the window's title bar, on every page of Pi. While a session shows in Coding, a
// press opens the graph's pane on the right of its chat, and closes it while it shows: the conversation is never
// left. With no session on the page (Home, Settings, Coding's start) a press opens the full-screen Agent Graph app,
// and from there goes back to where the person was, in place of the graph's history entry, as the gear at the rail's
// foot leaves Settings. It reads pressed while the graph shows, either way. Mounted for the page's life (`pageHold`);
// `TitleBarItem` puts it in the bar's own row among the page's items, so the bar lays it out (and folds it into ⋯
// where the row is too tight) and no host's window buttons are met: the bar keeps its items clear of them.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { homePath, navigate, redirect, useCommand } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { useSyncExternalStore } from "react";
import { wayBack } from "./back.ts";
import { ToggleCommand } from "./commands.ts";
import { doorDoes, doorPressed, sides } from "./door.ts";
import styles from "./graph.module.css";
import { GraphIcon } from "./icons.tsx";
import { GraphApp } from "./own.web.ts";

/** The button's id in the bar, for a replaced bar view to place or drop it. */
export const BAR_ITEM = "local.graph.open";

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

/** The title bar's button (see the file's head); draws nothing else. */
export function BarButton() {
	const inGraph = useDrawingApp() === GraphApp;
	const at = { inGraph, ...useSyncExternalStore(sides.subscribe, sides.now, sides.now) };
	const shown = doorPressed(at);
	const toggle = () => {
		switch (doorDoes(at)) {
			case "open":
				return sides.open();
			case "close":
				return sides.close();
			case "back": {
				const back = wayBack(remembered(), GraphApp);
				remember(null);
				return redirect(back);
			}
			case "app":
				remember(`${location.pathname}${location.search}`);
				return navigate(homePath([], GraphApp));
		}
	};
	useCommand(ToggleCommand, toggle);
	return (
		<TitleBarItem id={BAR_ITEM}>
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<IconButton
							aria-label="Agent Graph"
							aria-pressed={shown}
							className={styles.door}
							data-graph-door=""
							density="compact"
							onClick={toggle}
						/>
					}
				>
					<GraphIcon />
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner side="bottom">
						<Tooltip.Popup>Agent Graph</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		</TitleBarItem>
	);
}
