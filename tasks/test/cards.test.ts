import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Card,
	COLUMNS,
	changed,
	cleanTitle,
	columnsOf,
	fieldTime,
	firstMessage,
	isSave,
	LABELS,
	lengthLabel,
	lengthsWith,
	matches,
	newCard,
	ordered,
	PLAN_START_MAX,
	PLAN_START_MIN,
	PRIORITIES,
	PRIORITY_LABELS,
	planOf,
	SESSION_LABELS,
	saveChange,
	sessionName,
	sessionState,
	startStep,
	taskOf,
	timeOfField,
} from "../cards.ts";

const card = (id: string, over: Partial<Card> = {}): Card => ({
	id,
	title: id,
	description: "",
	priority: "none",
	column: "backlog",
	createdAt: 0,
	...over,
});

it("has bb's five columns and priorities, each with its words", () => {
	assert.deepEqual(COLUMNS, ["backlog", "in-progress", "blocked", "review", "done"]);
	assert.deepEqual(
		COLUMNS.map((column) => LABELS[column]),
		["Backlog", "In progress", "Blocked", "Review", "Done"],
	);
	assert.deepEqual(PRIORITIES, ["none", "urgent", "high", "medium", "low"]);
	assert.equal(PRIORITY_LABELS.none, "No priority");
	assert.equal(PRIORITY_LABELS.urgent, "Urgent");
});

it("trims a title and refuses an empty one", () => {
	assert.equal(cleanTitle("  Ship it \n"), "Ship it");
	assert.equal(cleanTitle(" \t\n"), null);
	assert.equal(cleanTitle(""), null);
});

it("makes a card in the backlog with no priority unless told", () => {
	assert.deepEqual(newCard({ title: " A " }, "t1", 5), {
		id: "t1",
		title: "A",
		description: "",
		priority: "none",
		column: "backlog",
		createdAt: 5,
	});
	assert.deepEqual(newCard({ title: "B", description: "why", priority: "high", column: "review" }, "t2", 6), {
		id: "t2",
		title: "B",
		description: "why",
		priority: "high",
		column: "review",
		createdAt: 6,
	});
	assert.equal(newCard({ title: "  " }, "t3", 7), null);
});

it("changes only the fields named", () => {
	const before = card("t", { title: "Old", description: "text", priority: "low", column: "review", createdAt: 9 });
	assert.deepEqual(changed(before, { priority: "urgent" }), { ...before, priority: "urgent" });
	assert.deepEqual(changed(before, { title: " New ", description: "" }), { ...before, title: "New", description: "" });
	assert.deepEqual(changed(before, { column: "done" }), { ...before, column: "done" });
	assert.deepEqual(changed(before, {}), before);
	assert.equal(changed(before, { title: "   " }), null);
});

it("keeps cards in the order they were made", () => {
	const cards = [card("c", { createdAt: 2 }), card("b", { createdAt: 1 }), card("a", { createdAt: 2 })];
	assert.deepEqual(
		ordered(cards).map(({ id }) => id),
		["b", "a", "c"],
	);
});

it("filters by title, whatever the case, and takes an empty filter as none", () => {
	const one = card("t", { title: "Fix the Sidebar", description: "rail" });
	assert.equal(matches(one, "sidebar"), true);
	assert.equal(matches(one, "  SIDE "), true);
	assert.equal(matches(one, ""), true);
	assert.equal(matches(one, "   "), true);
	assert.equal(matches(one, "rail"), false);
});

it("puts each card in its column, every column there, filtered", () => {
	const cards = [
		card("a", { column: "done", createdAt: 3, title: "Alpha" }),
		card("b", { column: "backlog", createdAt: 2, title: "Beta" }),
		card("c", { column: "backlog", createdAt: 1, title: "Alphabet" }),
	];
	const all = columnsOf(cards, "");
	assert.deepEqual(
		all.map(({ column, cards: inside }) => [column, inside.map(({ id }) => id)]),
		[
			["backlog", ["c", "b"]],
			["in-progress", []],
			["blocked", []],
			["review", []],
			["done", ["a"]],
		],
	);
	assert.deepEqual(
		columnsOf(cards, "alpha").map(({ cards: inside }) => inside.map(({ id }) => id)),
		[["c"], [], [], [], ["a"]],
	);
});

it("takes Cmd+Enter and Ctrl+Enter as save, and no other key", () => {
	assert.equal(isSave({ key: "Enter", metaKey: true, ctrlKey: false }), true);
	assert.equal(isSave({ key: "Enter", metaKey: false, ctrlKey: true }), true);
	assert.equal(isSave({ key: "Enter", metaKey: false, ctrlKey: false }), false);
	assert.equal(isSave({ key: "s", metaKey: true, ctrlKey: false }), false);
	assert.equal(isSave({ key: "Enter", metaKey: true, ctrlKey: false, isComposing: true }), false);
});

it("says a task to a new session as its title, then its description, then its id on the board", () => {
	assert.equal(
		firstMessage({ id: "t1", title: "Fix the rail", description: "" }),
		"Fix the rail\n\n(Task t1 on the Tasks board.)",
	);
	assert.equal(
		firstMessage({ id: "t1", title: "Fix the rail", description: "  \n" }),
		"Fix the rail\n\n(Task t1 on the Tasks board.)",
	);
	assert.equal(
		firstMessage({ id: "t1", title: "Fix the rail", description: "It jumps.\nSee the foot.\n" }),
		"Fix the rail\n\nIt jumps.\nSee the foot.\n\n(Task t1 on the Tasks board.)",
	);
});

it("names the session by the task's title, on one line, within a name's bound", () => {
	assert.equal(sessionName("Fix the rail"), "Fix the rail");
	assert.equal(sessionName("Fix\n the   rail"), "Fix the rail");
	assert.equal(sessionName("x".repeat(500)).length, 200);
});

it("reads a session's state from what its row asks and whether it answered", () => {
	assert.equal(sessionState({ attention: "working", summary: null }), "working");
	assert.equal(sessionState({ attention: "needs-you", summary: { answeredAt: 5 } }), "needs-you");
	assert.equal(sessionState({ attention: "failed", summary: { answeredAt: 5 } }), "failed");
	assert.equal(sessionState({ attention: "none", summary: { answeredAt: 5 } }), "idle");
	assert.equal(sessionState({ attention: "none", summary: null }), "started");
	assert.equal(sessionState({ attention: "none", summary: {} }), "started");
	assert.deepEqual(
		(["started", "working", "needs-you", "idle", "failed"] as const).map((state) => SESSION_LABELS[state]),
		["Started", "Working", "Needs you", "Idle", "Failed"],
	);
});

it("keeps a card's session through a change", () => {
	const linked = { ...card("t"), session: "s1" };
	assert.equal(changed(linked, { column: "done" })?.session, "s1");
});

it("saves what the form changed since it opened, not what others changed meanwhile", () => {
	const opened = card("t", { title: "Old", description: "text", priority: "low", column: "backlog" });
	const draft = {
		title: opened.title,
		description: opened.description,
		priority: opened.priority,
		column: opened.column,
	};
	// Nothing touched: nothing to save, whatever the card is now.
	assert.deepEqual(saveChange(opened, draft), {});
	assert.deepEqual(saveChange(opened, { ...draft, title: " New " }), { title: "New" });
	assert.deepEqual(saveChange(opened, { ...draft, description: "", column: "done" }), {
		description: "",
		column: "done",
	});
	assert.deepEqual(saveChange(opened, { ...draft, priority: "urgent" }), { priority: "urgent" });
	assert.equal(saveChange(opened, { ...draft, title: "  " }), null);
});

it("saves a plan only where the person changed it", () => {
	const start = new Date(2027, 2, 10, 14, 30).getTime();
	const plan = { start, minutes: 30 };
	const { title, description, priority, column } = card("t");
	const draft = { title, description, priority, column };
	const planned = card("t", { plan });
	// The same plan, none where there was none, or nothing said of it: not in the change.
	assert.deepEqual(saveChange(planned, { ...draft, plan: { ...plan } }), {});
	assert.deepEqual(saveChange(card("t"), { ...draft, plan: null }), {});
	assert.deepEqual(saveChange(planned, draft), {});
	assert.deepEqual(saveChange(planned, { ...draft, title: "New", plan }), { title: "New" });
	// Set, moved, made longer, cleared: whole, with the other fields.
	assert.deepEqual(saveChange(card("t"), { ...draft, plan }), { plan });
	assert.deepEqual(saveChange(planned, { ...draft, plan: { start: start + 1, minutes: 30 } }), {
		plan: { start: start + 1, minutes: 30 },
	});
	assert.deepEqual(saveChange(planned, { ...draft, column: "done", plan: { start, minutes: 45 } }), {
		column: "done",
		plan: { start, minutes: 45 },
	});
	assert.deepEqual(saveChange(planned, { ...draft, plan: null }), { plan: null });
	assert.equal(saveChange(planned, { ...draft, title: " ", plan: null }), null);
});

it("writes a time as the date field holds it, and reads it back in the same zone", () => {
	const at = new Date(2027, 2, 5, 9, 7).getTime();
	assert.equal(fieldTime(at), "2027-03-05T09:07");
	assert.equal(fieldTime(at + 59_999), "2027-03-05T09:07");
	assert.equal(timeOfField("2027-03-05T09:07"), at);
	assert.equal(timeOfField("2027-03-05T09:07:30"), at + 30_000);
	for (const bound of [PLAN_START_MIN, PLAN_START_MAX]) assert.equal(timeOfField(fieldTime(bound)), bound);
});

it("reads no time from a date field that is empty, half typed, no day or out of bounds", () => {
	for (const text of [
		"",
		"2027-03-05",
		"2027-03-05T",
		"2027-03-05T9",
		"2027-02-30T09:00",
		"2027-13-01T09:00",
		"2027-03-05T24:00",
		"2027-03-05T09:60",
		"0002-03-05T09:00",
		"1999-12-30T09:00",
		"2100-01-03T09:00",
		"12027-03-05T09:00",
	]) {
		assert.equal(timeOfField(text), null, text);
	}
});

it("keeps a plan's start to the millisecond where only its length changed", () => {
	const start = new Date(2027, 2, 10, 14, 30, 12, 5).getTime();
	const opened = { start, minutes: 50 };
	assert.deepEqual(planOf(opened, fieldTime(start), 45), { start, minutes: 45 });
	assert.deepEqual(planOf(opened, "2027-03-10T14:31", 50), {
		start: new Date(2027, 2, 10, 14, 31).getTime(),
		minutes: 50,
	});
	assert.equal(planOf(opened, "", 50), null);
	assert.deepEqual(planOf(undefined, "2027-03-10T14:31", 30), {
		start: new Date(2027, 2, 10, 14, 31).getTime(),
		minutes: 30,
	});
});

it("offers nine lengths, and the task's own odd one in its place", () => {
	const offered = [15, 30, 45, 60, 90, 120, 180, 240, 480];
	assert.deepEqual(lengthsWith(undefined), offered);
	assert.deepEqual(lengthsWith(90), offered);
	assert.deepEqual(lengthsWith(100), [15, 30, 45, 60, 90, 100, 120, 180, 240, 480]);
	assert.deepEqual([15, 60, 90, 480, 61, 100, 1440].map(lengthLabel), [
		"15 minutes",
		"1 hour",
		"1.5 hours",
		"8 hours",
		"1 hour 1 minute",
		"1 hour 40 minutes",
		"24 hours",
	]);
});

it("reads a stored task whatever its column and priority say", () => {
	const stored = { id: "t", title: "A", description: "", priority: "high", column: "review", createdAt: 3 };
	assert.deepEqual(taskOf(stored), stored);
	assert.deepEqual(taskOf({ ...stored, priority: "someday", column: "icebox" }), {
		...stored,
		priority: "none",
		column: "backlog",
	});
});

it("decides what Start does by how the task's session stands", () => {
	assert.equal(startStep({ session: "none", sent: false }), "make");
	assert.equal(startStep({ session: "removed", sent: true }), "make");
	assert.equal(startStep({ session: "removed", sent: false }), "make");
	assert.equal(startStep({ session: "live", sent: false }), "send");
	assert.equal(startStep({ session: "live", sent: true }), "started");
	assert.equal(startStep({ session: "archived", sent: true }), "archived");
	assert.equal(startStep({ session: "archived", sent: false }), "archived");
});
