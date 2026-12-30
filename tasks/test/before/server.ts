// The two tables of version 0.4.0, declared as that version declared them, and a way to write rows into them:
// plan.test.ts starts a server on this, then puts the present plugin in its place on the same store.

import { type Brand, bool, defineFacet, json, num, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Before, Stored, tasksPlugin } from "./plugin.ts";

type TaskId = Brand<string, "local.tasks.task">;

const Rows = tasksPlugin.table("tasks", {
	version: 1,
	columns: { id: str(), at: num(), card: json(Stored, { version: 1 }) },
	key: ["id"],
});

const Links = tasksPlugin.table("sessions", {
	version: 1,
	columns: { task: str<TaskId>(), session: WorkspaceId, at: num(), sent: bool() },
	key: ["task"],
});

export default defineFacet((host) => {
	host.serve(Before, (_params, self) => {
		const rows = self.table(Rows);
		const links = self.table(Links);
		return {
			fill: (input, ctx) =>
				self.tx(async (tx) => {
					for (const card of input.tasks) tx.put(rows, { id: card.id, at: card.createdAt, card });
					for (const link of input.links) tx.put(links, { ...link, task: link.task as TaskId });
					return null;
				}, ctx),
		};
	});
});
