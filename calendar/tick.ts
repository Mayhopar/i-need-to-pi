// Where a task goes when its checkbox is pressed, with nothing of Pi in it.

/**
 * The column a press on the checkbox moves a task in `column` to: done, or from there back to the one it was ticked
 * from. `before`: that column, where this page saw it; else the backlog.
 */
export function tickedColumn<Column extends string>(
	column: Column,
	before: Column | undefined,
): Column | "done" | "backlog" {
	if (column !== "done") return "done";
	return before === undefined || before === "done" ? "backlog" : before;
}
