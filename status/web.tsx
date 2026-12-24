import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, plugin } from "@earendil-works/pi-roam/v1/web";
import { Strip } from "./strip.tsx";

// Named here instead of imported from the subagents' contract, as the bundle's other plugins name Coding's parts: Pi
// Roam 1.10.0 refuses to build a contract import when it was started through a path spelled in another case than the
// folder's.
const SubagentsBar = plugin("pi.subagents").component<{ readonly session: SessionId }>("bar");

export default defineFacet((_host, self) => {
	// In place of Pi's subagents chip: the one place above a session's input.
	self.contribute(Components, [componentOf(SubagentsBar, Strip, { replaces: true })]);
});
