// What the apps' parts share on the page: the session areas (`areas`, told by `AreaLink` from inside each area), the
// launcher's token, the rows the launcher and the bar draw (from the registry Coding's "+" menu reads), and the pins,
// kept in this browser.

import { plugin, useMessageText, useNarrowViewport, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { commandsAt, runCommand } from "@earendil-works/pi-roam/v1/web/kit";
import { type SessionPart, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useEffect, useMemo, useSyncExternalStore } from "react";
import { type BundleApp, partOfPane, pinsOf, rowsOf, withPin } from "./apps.ts";
import { Areas } from "./areas.ts";

/** The launcher, a view of a session's side area. */
export const AppsPane = plugin("local.frame").sidePart<undefined>("apps");

/** The page's session areas. */
export const areas = new Areas<SessionTabs>();

/** What puts an area's chat back beside the tabs it shares its group with, by the area's key (merge.tsx sets it). */
export const pulls = new WeakMap<object, () => void>();

/** Pi's own "Zoom pane": the focused pane's group drawn alone, the others kept mounted out of sight; again to end. */
const ZOOM = "pi.layout.zoom";

/** The chat's pane in area `tabs`. */
export function chatOf(tabs: SessionTabs) {
	return tabs.views.find((view) => view.kind === "transcript")?.pane;
}

/** The panes area `tabs` shows now: on a phone the one view; else each group's own, as the layout laid them out. */
function visibleOf(tabs: SessionTabs, narrow: boolean): readonly string[] {
	const element = tabs.area.current;
	if (narrow || element === null) return [tabs.shown];
	return [...element.querySelectorAll("[data-pane-body][data-pane]")].flatMap((body) =>
		body.getClientRects().length === 0 ? [] : (body.getAttribute("data-pane") ?? []),
	);
}

/** The views that are tabs of the chat's own group in area `tabs`; none on a phone, which draws no groups. */
function mergedOf(tabs: SessionTabs, narrow: boolean): readonly string[] {
	const chat = chatOf(tabs);
	if (narrow || chat === undefined) return [];
	const group = tabs.area.current
		?.querySelector(`[data-pane-tab="${CSS.escape(chat)}"]`)
		?.closest("[data-pane-group]");
	return [...(group?.querySelectorAll("[data-pane-tab]") ?? [])].flatMap((tab) => {
		const pane = tab.getAttribute("data-pane-tab");
		return pane === null || pane === chat ? [] : [pane];
	});
}

/** Whether area `tabs` draws the chat's group alone (zoomed), the views beside it out of sight. */
function hiddenOf(tabs: SessionTabs, narrow: boolean): boolean {
	const chat = chatOf(tabs);
	if (narrow || chat === undefined) return false;
	const zoomed = tabs.area.current?.querySelector("[data-pane-group][data-zoomed]");
	return zoomed?.querySelector(`[data-pane-tab="${CSS.escape(chat)}"]`) != null;
}

/**
 * Hides the views beside the chat of area `tabs`, or shows them again: Pi's own zoom of the focused pane's group,
 * run as its key runs it (the layout handles the command in the scope around it). Asked while the chat has the focus,
 * so the group left alone is the chat's. `false` where the layout handles no such command.
 */
export function zoom(tabs: SessionTabs): boolean {
	const layout = tabs.area.current?.querySelector("[data-pane-layout]") ?? null;
	const handled = layout === null ? undefined : commandsAt(layout).find((each) => each.command === ZOOM);
	if (handled === undefined) return false;
	runCommand(ZOOM, () => handled.handler.run(undefined), undefined);
	return true;
}

/**
 * Tells the page's store of the session area it is drawn in: nothing outside an area. Draws nothing. Mounted beside
 * the area's pane layout on a desktop (merge.tsx), so also while the chat is a tab out of sight; on a phone, which has
 * no such layout, by the composer of every conversation (a part of its footer) and by the launcher.
 */
export function AreaLink() {
	const tabs = useSessionTabs();
	return tabs === undefined ? null : <Linked tabs={tabs} />;
}

function Linked({ tabs }: { readonly tabs: SessionTabs }) {
	const narrow = useNarrowViewport();
	// After each commit of the area: the panes its groups show are in the page by then, and the layout's commands act
	// on the pane focused now.
	useEffect(() => {
		// A hide asked for while another view had the focus: done now that the chat has it.
		if (areas.wanted(tabs.area) && tabs.shown === chatOf(tabs) && areas.take(tabs.area, Date.now())) zoom(tabs);
		return areas.link(tabs.area, tabs, {
			visible: visibleOf(tabs, narrow),
			merged: mergedOf(tabs, narrow),
			hidden: hiddenOf(tabs, narrow),
		});
	}, [tabs, narrow]);
	return null;
}

/**
 * Opens side entry `part` in area `tabs` in the launcher's place, if the launcher is open. On a desktop the view
 * first, placed where views last went (the launcher's own group), then the launcher out of its way. On a phone, where
 * one view shows at a time and closing the shown one shows the one before it, the launcher goes first.
 */
export function openApp(tabs: SessionTabs, part: string, narrow: boolean): void {
	const launcher =
		part === AppsPane.part ? undefined : tabs.views.find((view) => partOfPane(view.pane) === AppsPane.part);
	if (narrow && launcher !== undefined) tabs.close([launcher.pane]);
	tabs.open({ kind: "part", part });
	if (!narrow && launcher !== undefined) tabs.close([launcher.pane]);
}

/** The areas as the bar reads them. */
export function useAreas() {
	return useSyncExternalStore(areas.subscribe, areas.now, areas.now);
}

/** A row of the launcher: a side entry's part, its name and icon, and what it says of itself as an app. */
export type AppRow = {
	readonly part: string;
	readonly title: string;
	readonly icon: ComponentType;
	readonly app: BundleApp | undefined;
};

/** The launcher's rows: the bundle's apps, then Pi's views (apps.ts, `rowsOf`), named in the reader's words. */
export function useRows(): { readonly apps: readonly AppRow[]; readonly views: readonly AppRow[] } {
	const parts = useRegistry(SessionParts);
	const text = useMessageText();
	return useMemo(() => {
		const rows = rowsOf<SessionPart>(parts ?? [], AppsPane.part);
		const drawn = (list: typeof rows.apps) =>
			list.flatMap(({ entry, app }): AppRow[] =>
				entry.slot === "side" ? [{ part: entry.part, title: text(entry.title), icon: entry.icon, app }] : [],
			);
		return { apps: drawn(rows.apps), views: drawn(rows.views) };
	}, [parts, text]);
}

/** Where the pins are kept: this browser's storage, for the person using it. */
const KEY = "local.frame.pins";

function kept(): readonly string[] {
	try {
		return pinsOf(localStorage.getItem(KEY));
	} catch {
		return [];
	}
}

let pins: readonly string[] | undefined;
const pinListeners = new Set<() => void>();

const pinsNow = (): readonly string[] => {
	pins ??= kept();
	return pins;
};

function setPins(next: readonly string[]): void {
	pins = next;
	for (const changed of [...pinListeners]) changed();
}

/** Another tab of this browser pinned or unpinned: this one follows. */
function onStorage(event: StorageEvent): void {
	if (event.key === KEY) setPins(kept());
}

function subscribePins(changed: () => void): () => void {
	if (pinListeners.size === 0) window.addEventListener("storage", onStorage);
	pinListeners.add(changed);
	return () => {
		pinListeners.delete(changed);
		if (pinListeners.size === 0) window.removeEventListener("storage", onStorage);
	};
}

/** The pinned parts, in the order they were pinned. */
export function usePins(): readonly string[] {
	return useSyncExternalStore(subscribePins, pinsNow, pinsNow);
}

/** Pins `part`, or unpins it. */
export function togglePin(part: string): void {
	const next = withPin(pinsNow(), part);
	setPins(next);
	try {
		localStorage.setItem(KEY, JSON.stringify(next));
	} catch {
		// No storage (a private window that refuses it): the pins last as long as the page.
	}
}
