// The pane's part that lives in every session's frame, also while the pane is closed (a side entry's `commands`): it
// tells the plugin's command (bar.tsx) that a session's area is on the page and how to open the pane in it. Draws nothing.

import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent } from "react";
import { sides } from "./door.ts";

/** Gives the command session `session`'s opener while its frame is mounted (see the file's head). */
export function GraphPaneDoor({ open }: SideCommandsProps<undefined>) {
	// The frame hands a new function each render: the one of the moment is called.
	const opened = useEffectEvent(() => open());
	useEffect(() => sides.opener(() => opened()), []);
	return null;
}
