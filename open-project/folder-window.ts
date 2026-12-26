// The Mac's folder window, run with macOS's own `osascript`: the page can't ask for one that answers a folder's path,
// and the Mac app's bridge has no message for it.

import { execFile } from "node:child_process";
import { NAME_MAX } from "@earendil-works/pi-roam/v1";

/** How the window ended: the folder picked, cancelled (its signal's abort too), or why there was no window. */
export type Picked =
	| { readonly kind: "folder"; readonly path: string }
	| { readonly kind: "cancelled" }
	| { readonly kind: "failed"; readonly error: Error };

/**
 * An open panel for one folder, above the other apps' windows (a program with no window of its own isn't let in front
 * by activating alone) and on the Space in sight, a full-screen app's too. It prints the folder's path as JSON, `null` for a cancel. The bridge gives integers as text,
 * hence `Number`.
 */
const SCRIPT = `
ObjC.import("AppKit");
const app = $.NSApplication.sharedApplication;
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
const panel = $.NSOpenPanel.openPanel;
panel.canChooseDirectories = true;
panel.canChooseFiles = false;
panel.canCreateDirectories = true;
panel.allowsMultipleSelection = false;
panel.message = "Choose the project's folder";
panel.prompt = "Open";
panel.level = $.NSModalPanelWindowLevel;
panel.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces | $.NSWindowCollectionBehaviorFullScreenAuxiliary;
app.activateIgnoringOtherApps(true);
JSON.stringify(Number(panel.runModal) === Number($.NSModalResponseOK) ? panel.URL.path.js : null);
`;

/** Shows the window until the person picks or cancels; `signal` closes it. */
export function pickFolder(signal: AbortSignal): Promise<Picked> {
	return new Promise((resolve) => {
		execFile("osascript", ["-l", "JavaScript", "-e", SCRIPT], { signal }, (error, out, said) => {
			if (signal.aborted) resolve({ kind: "cancelled" });
			else if (error === null) resolve(pickedOf(out));
			// Not the error itself: its text is the whole script.
			else resolve({ kind: "failed", error: new Error(`osascript ended with ${error.code}: ${said.trim()}`) });
		});
	});
}

/** What the script printed, as how the window ended. */
export function pickedOf(out: string): Picked {
	let path: unknown;
	try {
		path = JSON.parse(out);
	} catch {
		return { kind: "failed", error: new Error("it answered no JSON") };
	}
	if (path === null) return { kind: "cancelled" };
	if (typeof path === "string" && path.startsWith("/")) return { kind: "folder", path };
	return { kind: "failed", error: new Error("it answered no folder") };
}

/** The name a project gets from its folder. */
export function projectName(folder: string): string {
	const name = folder.split("/").findLast((part) => part.trim() !== "");
	return (name ?? folder).slice(0, NAME_MAX);
}
