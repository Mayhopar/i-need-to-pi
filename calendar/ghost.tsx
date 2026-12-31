// The card under the pointer that says what is dragged. After `DragGhost.tsx` of the owner's Calendar app: it is drawn
// over everything, outside the pane that would cut it off, and not at all over the hours, where the dashed preview says
// it.

import { createPortal } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import styles from "./calendar.module.css";
import { fillOf, useInk } from "./color.ts";
import drag from "./drag.module.css";
import type { DragController } from "./drag.tsx";
import { titleOf } from "./items.ts";

export function Follower({ dragging, follower }: Pick<DragController, "dragging" | "follower">) {
	const fill = fillOf(dragging?.item.kind ?? "task");
	const ink = useInk(fill);
	if (dragging === undefined || dragging.landing !== undefined) return null;
	const style: CSSProperties = { background: fill, color: `rgb(${ink})` };
	return createPortal(
		<div
			aria-hidden
			className={`${styles.colors} ${drag.follower}`}
			data-calendar-follower=""
			ref={follower}
			style={style}
		>
			<span className={drag.title}>{titleOf(dragging.item)}</span>
		</div>,
		document.body,
	);
}
