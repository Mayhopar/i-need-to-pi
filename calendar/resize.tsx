// The edges of a planned task, dragged to make it longer or shorter: the block shows it meanwhile. After
// `useCalendarResize.ts` of the owner's Calendar app.

import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { minutesIn } from "./drag.ts";
import { useFollowPress } from "./drag.tsx";
import { type Plan, samePlan } from "./geometry.ts";
import { resizeVerdict } from "./gesture.ts";
import type { Piece, TaskItem } from "./items.ts";
import { resizedTo, type Taken } from "./resize.ts";

/** A task whose edge is dragged, planned as its block shows it. */
export type Resizing = TaskItem & { readonly plan: Plan };

type ResizeController = {
	readonly resizing: Resizing | undefined;
	/** The edge `edge` of `piece`, which shows it, was pressed. */
	readonly press: (event: PointerEvent, piece: Piece, edge: Taken["edge"]) => void;
};

/** `onPlan` keeps what an edge was dragged to. */
export function useResize(onPlan: (task: TaskItem, plan: Plan) => void): ResizeController {
	const [resizing, setResizing] = useState<Resizing>();
	const follow = useFollowPress();
	const latest = useRef(onPlan);
	useLayoutEffect(() => {
		latest.current = onPlan;
	});

	const press: ResizeController["press"] = (event, piece, edge) => {
		// A finger has no hover to find an edge with: it drags the block.
		if (event.button !== 0 || event.pointerType === "touch") return;
		const column = event.currentTarget.closest("[data-calendar-day]");
		const { item, day } = piece;
		if (column === null || item.kind !== "task" || item.plan === undefined) return;
		// The block's own press would move it.
		event.stopPropagation();
		const { plan } = item;
		const grab = minutesIn(column, event.clientY) - (edge === "end" ? piece.to : piece.from);
		const at = (y: number) => resizedTo(plan, { edge, day, grab }, minutesIn(column, y));
		follow(event, {
			verdict: resizeVerdict,
			onMove: ({ y }) => {
				const next = at(y);
				setResizing((before) => (before && samePlan(before.plan, next) ? before : { ...item, plan: next }));
			},
			onDrop: ({ y }) => {
				const next = at(y);
				if (!samePlan(plan, next)) latest.current(item, next);
			},
			onEnd: () => setResizing(undefined),
		});
	};
	return { resizing, press };
}
