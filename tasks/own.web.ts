// The plugin's one name of the page alone: the token of the board's pane beside a session.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The board as a view of a session's side area: in its "+" menu, and what the rail's Tasks row opens there. */
export const TasksPane = plugin("local.tasks").sidePart<undefined>("pane");
