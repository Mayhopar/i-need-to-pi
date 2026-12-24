// Where the title bar's button goes back to: the address the person was at when they opened the graph with it. Pure;
// bar.tsx keeps the address (in the tab's session storage, so a reload inside the graph still knows the way back).

/** Whether app `app` draws the page at `address` because the address names it (`?app=`). */
export function drawsApp(address: string, app: string): boolean {
	const query = address.split("?")[1]?.split("#")[0] ?? "";
	return query.split("&").some((pair) => pair === `app=${app}`);
}

/**
 * The address to leave the graph for: `remembered`, where it is a path of this page and not the graph's own; else
 * home. What is remembered comes back out of storage, so it is checked as input: a path, never another origin.
 */
export function wayBack(remembered: string | null, app: string): string {
	if (remembered === null || !remembered.startsWith("/") || remembered.startsWith("//")) return "/";
	return drawsApp(remembered, app) ? "/" : remembered;
}
