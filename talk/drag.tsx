// A contact dragged onto an agent chat in the sidebar: a frame around the chat it would go to, and the popup where it is
// let go (share.tsx). The chats' rows are Pi's own and found by their markup, as Framelift's drag finds them; if that
// changes, Share a chat… in the contact's menu still does it. Only a chat the person may share takes the drop.

import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { mentionPart, PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { type DragEvent as ReactDragEvent, useEffect, useMemo, useRef, useState } from "react";
import { useChats } from "./chats.ts";
import { ShareChat } from "./share.tsx";
import styles from "./talk.module.css";

type Who = { readonly person: PersonId; readonly name: string };
type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/** The contact being dragged on this page: a drag's data can't be read before it is dropped. */
let dragged: Who | undefined;

/** What a contact's row puts on its drag: their mention, which a chat's message field takes as one. */
export function dragContact(event: ReactDragEvent, who: Who, from: WorkspaceId): void {
	dragged = who;
	const mention = mentionPart(PartyMention, { kind: "person", person: who.person }, who.name);
	dragMentions(event.dataTransfer, { from, mentions: [mention] }, who.name);
}

/** The chat's row `target` is in, if any: a pinned one too. */
function chatAt(target: EventTarget | null): { readonly chat: WorkspaceId; readonly row: Element } | undefined {
	if (!(target instanceof Element)) return undefined;
	const item = target.closest<HTMLElement>("[data-coding-item-of], [data-coding-pinned-item]");
	if (item === null) return undefined;
	const { codingPinnedItem: pinned, codingItem: id, codingItemOf: kind } = item.dataset;
	const chat = pinned ?? (kind === "session" ? id : undefined);
	return chat === undefined ? undefined : { chat: chat as WorkspaceId, row: item.firstElementChild ?? item };
}

const boxOf = (row: Element): Box => {
	const { left, top, width, height } = row.getBoundingClientRect();
	return { left, top, width, height };
};

export function ContactDrop() {
	const chats = useChats("share");
	const sharable = useMemo(() => new Set(chats?.map(({ workspace }) => workspace)), [chats]);
	const may = useRef(sharable);
	may.current = sharable;
	const [frame, setFrame] = useState<Box>();
	const [dropped, setDropped] = useState<Who & { readonly chat: WorkspaceId }>();
	useEffect(() => {
		const at = (event: DragEvent) => {
			const found = dragged === undefined ? undefined : chatAt(event.target);
			return found !== undefined && may.current.has(found.chat) ? found : undefined;
		};
		const over = (event: DragEvent) => {
			const found = at(event);
			setFrame((last) => {
				const next = found === undefined ? undefined : boxOf(found.row);
				return last?.top === next?.top && last?.left === next?.left && last?.width === next?.width ? last : next;
			});
			if (found === undefined || event.dataTransfer === null) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
		};
		const drop = (event: DragEvent) => {
			const [found, who] = [at(event), dragged];
			end();
			if (found === undefined || who === undefined) return;
			event.preventDefault();
			setDropped({ ...who, chat: found.chat });
		};
		const end = () => {
			dragged = undefined;
			setFrame(undefined);
		};
		document.addEventListener("dragover", over);
		document.addEventListener("drop", drop);
		document.addEventListener("dragend", end);
		return () => {
			document.removeEventListener("dragover", over);
			document.removeEventListener("drop", drop);
			document.removeEventListener("dragend", end);
		};
	}, []);
	return (
		<>
			{frame === undefined
				? null
				: createPortal(
						<div
							className={styles.frame}
							data-talk-drop=""
							style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
						/>,
						document.body,
					)}
			{dropped === undefined ? null : (
				<ShareChat {...dropped} key={`${dropped.person} ${dropped.chat}`} onClose={() => setDropped(undefined)} />
			)}
		</>
	);
}
