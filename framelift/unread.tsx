// "Mark as unread" and "Mark as read" in a chat's menu in the sidebar. Pi's own read mark on a chat only moves forward,
// so a chat already read gets a mark of ours beside it (own.ts), and its row is handed to Pi's row view as one not read:
// Pi draws the dot it draws for any unread chat. Opening the chat takes the mark back, and so does "Mark as read".

import { type Context, type EpochMs, MyMarks, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { CheckIcon, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, type ComponentType, useEffect, useMemo } from "react";
import { DotIcon } from "./apps-icons.tsx";
import { messages } from "./messages.ts";
import { LeftUnread } from "./own.ts";
import { leftUnread, marksAs, type Seen } from "./unread.ts";

const NO_READ = [] as const;

type Mark = (chat: WorkspaceId, mark: string, value: number, ctx: Context) => Promise<unknown>;

/** Sets a mark of the person's, while the sidebar is there (`MarksLink`): a menu item's `run` can hold nothing. */
let set: Mark | undefined;

const marked: Mark = async (...args) => {
	// The menu says it, and stays open.
	if (set === undefined) throw new Error("Not ready yet. Try again.");
	await set(...args);
};

/** Holds the person's marks for the menu's items. Draws nothing. */
export function MarksLink() {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held.plain : undefined;
	useEffect(() => {
		if (marks === undefined) return;
		const mine: Mark = (chat, mark, value, ctx) => marks.set({ workspace: chat, row: chat, mark, value }, ctx);
		set = mine;
		return () => {
			if (set === mine) set = undefined;
		};
	}, [marks]);
	return null;
}

/** What `row` says of its chat; `undefined` for anything else. */
function seen(row: RailRow): Seen | undefined {
	if (row.kind !== "workspace" || row.workspaceKind !== "pi.sessions.session" || row.presence.kind !== "present")
		return undefined;
	const { summary, marks } = row.presence;
	const [answeredAt, left] = [summary?.answeredAt, marks[LeftUnread.name]];
	return {
		status: markOf(row.presence),
		answeredAt: typeof answeredAt === "number" ? answeredAt : 0,
		left: typeof left === "number" ? left : 0,
	};
}

/** Pi's sidebar row `BuiltIn`, a chat marked as unread drawn as one. */
export function withLeftUnread(
	BuiltIn: ComponentType<ComponentProps<typeof RailRowView>>,
): ComponentType<ComponentProps<typeof RailRowView>> {
	return function Row({ row, model }) {
		const shown = useMemo((): RailRow => {
			const chat = seen(row);
			if (chat === undefined || !leftUnread(chat)) return row;
			if (row.kind !== "workspace" || row.presence.kind !== "present") return row;
			return { ...row, presence: { ...row.presence, marks: { ...row.presence.marks, [ReadAt.name]: 0 } } };
		}, [row]);
		return <BuiltIn model={model} row={shown} />;
	};
}

const item = (as: "read" | "unread", run: (chat: WorkspaceId, answeredAt: number, ctx: Context) => Promise<void>) =>
	({
		id: `local.frame.mark-${as}`,
		title: messages.message(as === "read" ? "markRead" : "markUnread"),
		icon: as === "read" ? CheckIcon : DotIcon,
		// After Pin.
		order: 5,
		appliesTo: (row) => {
			const chat = seen(row);
			return chat !== undefined && marksAs(chat) === as;
		},
		run: async (row, ctx) => {
			const chat = seen(row);
			if (chat !== undefined) await run(row.workspace, chat.answeredAt, ctx);
		},
	}) satisfies RailAction;

/** The menu's two items: a chat's row offers one of them, or neither. */
export const markActions: readonly RailAction[] = [
	item("unread", async (chat, answeredAt, ctx) => {
		await marked(chat, LeftUnread.name, answeredAt, ctx);
	}),
	item("read", async (chat, answeredAt, ctx) => {
		await marked(chat, ReadAt.name, answeredAt as EpochMs, ctx);
		await marked(chat, LeftUnread.name, 0, ctx);
	}),
];

/** Chat `session` is opened: no longer left unread. One marked while it is open stays so until it is opened again. */
export function useOpened(session: SessionId): void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(marks);
	useEffect(() => {
		if (marks === undefined) return;
		void overlap((ctx) =>
			marks.plain.set({ workspace: session, row: session, mark: LeftUnread.name, value: 0 }, ctx),
		);
	}, [marks, session, overlap]);
}
