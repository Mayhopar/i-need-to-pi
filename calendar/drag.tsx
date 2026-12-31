// What is dragged over the calendar, from its own rows and blocks (with the pointer) and from the Tasks board in another
// pane (the browser's own drag). Both lead to one target and to drop.ts. After `useDragController.ts` of the owner's
// Calendar app.

import {
	type PointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { TASK_DRAG } from "../tasks/contract.ts";
import { followPress, type Gesture, type Point, scrollAt, targetAt } from "./drag.ts";
import { type Dragged, type Drop, dropOf, landingOf, type Target } from "./drop.ts";
import { type Plan, samePlan } from "./geometry.ts";
import { activationVerdict } from "./gesture.ts";
import type { Item } from "./items.ts";

/** What is dragged, and where it would land. */
export type Dragging = {
	readonly item: Item;
	/** Over the hours: when it would be. */
	readonly landing: Plan | undefined;
	/** Over a month: the day it would be on. */
	readonly day: Date | undefined;
};

export type DragController = {
	readonly dragging: Dragging | undefined;
	/** Takes the card that follows the pointer (ghost.tsx), to move it. */
	readonly follower: (card: HTMLElement | null) => void;
	/** Something that shows `item` was pressed: it may become a drag. `grab`: see `Dragged`. */
	readonly press: (event: PointerEvent, item: Item, from: "menu" | "grid", grab: number) => void;
};

/** What follows one press at a time (drag.ts); it is let go of when the component goes. */
export function useFollowPress(): (event: PointerEvent, gesture: Gesture) => void {
	const letGo = useRef<() => void>(undefined);
	useEffect(() => () => letGo.current?.(), []);
	return (event, gesture) => {
		letGo.current?.();
		letGo.current = followPress(event.nativeEvent, gesture);
	};
}

/** The drags over `root`, whose items are `items`; `onDrop` does what a drop comes to. */
export function useDrag(
	root: RefObject<HTMLElement | null>,
	items: readonly Item[],
	canMove: (item: Item) => boolean,
	onDrop: (drop: Drop) => void,
): DragController {
	const [dragging, setDragging] = useState<Dragging>();
	/** Where the pointer is: the card follows it without anything being drawn anew. */
	const point = useRef<Point>({ x: 0, y: 0 });
	const card = useRef<HTMLElement | null>(null);
	const follow = useFollowPress();
	const latest = useRef({ items, onDrop });
	useLayoutEffect(() => {
		latest.current = { items, onDrop };
	});

	const place = useCallback(() => {
		if (card.current === null) return;
		// His: beside the pointer, not under it.
		card.current.style.left = `${point.current.x + 12}px`;
		card.current.style.top = `${point.current.y + 8}px`;
	}, []);
	const follower = useCallback(
		(element: HTMLElement | null) => {
			card.current = element;
			place();
		},
		[place],
	);

	/** What `at` is over, and the item as it is now: someone else may change it, or delete it, meanwhile. */
	const over = (dragged: Dragged, at: Point) => ({
		dragged: { ...dragged, item: latest.current.items.find(({ key }) => key === dragged.item.key) ?? dragged.item },
		target: root.current === null ? undefined : targetAt(root.current, at),
	});
	const move = (dragged: Dragged, at: Point) => {
		point.current = at;
		place();
		const { dragged: now, target } = over(dragged, at);
		const next: Dragging = {
			item: now.item,
			landing: target?.kind === "time" ? landingOf(now, target) : undefined,
			day: target?.kind === "day" ? target.day : undefined,
		};
		// Most moves change nothing but where the card is.
		setDragging((before) => (before && isSame(before, next) ? before : next));
		return target;
	};
	const drop = (from: Dragged, at: Point) => {
		const { dragged, target } = over(from, at);
		if (target !== undefined) latest.current.onDrop(dropOf(dragged, target, Date.now()));
	};
	const end = useCallback(() => setDragging(undefined), []);

	const press: DragController["press"] = (event, item, from, grab) => {
		if (event.button !== 0 || !event.isPrimary || !canMove(item)) return;
		const dragged: Dragged = { item, from, grab };
		follow(event, {
			verdict: activationVerdict,
			// Nowhere yet: his card alone says that it is picked up.
			onHold: (at) => {
				point.current = at;
				setDragging({ item, landing: undefined, day: undefined });
			},
			onMove: (at) => {
				move(dragged, at);
				scrolling.current ??= scrollWhile(dragged);
			},
			onDrop: (at) => {
				drop(dragged, at);
				// What was pressed may go away with the focus in it: the keys go on working.
				root.current?.focus({ preventScroll: true });
			},
			onEnd: () => {
				scrolling.current?.();
				scrolling.current = undefined;
				end();
			},
		});
	};

	/**
	 * Near an edge the days scroll, also while the pointer rests there, and what someone else changes shows at once. The
	 * browser does both for its own drags: it scrolls, and says where they are all the time.
	 */
	const scrolling = useRef<() => void>(undefined);
	const scrollWhile = (dragged: Dragged) => {
		let last = performance.now();
		let seen = latest.current.items;
		const step = (now: number) => {
			const scrolled = root.current !== null && scrollAt(root.current, point.current, now - last);
			if (scrolled || seen !== latest.current.items) move(dragged, point.current);
			seen = latest.current.items;
			last = now;
			frame = requestAnimationFrame(step);
		};
		let frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	};

	const onCard = useEffectEvent((id: string): Dragged | undefined => {
		const item = items.find(({ key }) => key === `task:${id}`);
		return item && { item, from: "board", grab: 0 };
	});
	const onMove = useEffectEvent(move);
	const onRelease = useEffectEvent(drop);
	useEffect(() => followCards({ onCard, onMove, onDrop: onRelease, onEnd: end }), [end]);

	return { dragging, follower, press };
}

/** Follows the board's cards wherever they are dragged on the page; answers what stops it. */
function followCards({
	onCard,
	onMove,
	onDrop,
	onEnd,
}: {
	/** What is dragged, by its task's id; none where the calendar doesn't know it. */
	readonly onCard: (task: string) => Dragged | undefined;
	/** Answers what is under it. */
	readonly onMove: (dragged: Dragged, at: Point) => Target | undefined;
	readonly onDrop: (dragged: Dragged, at: Point) => void;
	readonly onEnd: () => void;
}): () => void {
	const listeners = new AbortController();
	const listen = <Type extends keyof WindowEventMap>(
		type: Type,
		listener: (event: WindowEventMap[Type]) => void,
		capture = false,
	) => window.addEventListener(type, listener, { capture, signal: listeners.signal });
	let dragged: Dragged | undefined;
	const end = () => {
		if (dragged === undefined) return;
		dragged = undefined;
		onEnd();
	};
	/** The menu takes nothing from the board. */
	const lands = (target: Target | undefined) => target !== undefined && target.kind !== "menu";

	// After the board's own listener, which says which task it is; later events don't.
	listen("dragstart", ({ dataTransfer }) => {
		end();
		const task = dataTransfer?.getData(TASK_DRAG);
		dragged = task ? onCard(task) : undefined;
		if (dragged === undefined) return;
		// The browser's picture of the card: the calendar draws his.
		const nothing = document.createElement("canvas");
		nothing.width = nothing.height = 1;
		dataTransfer?.setDragImage(nothing, 0, 0);
	});
	listen("dragover", (event) => {
		if (dragged === undefined) return;
		if (!lands(onMove(dragged, { x: event.clientX, y: event.clientY }))) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
	});
	listen("drop", (event) => {
		if (dragged === undefined) return;
		const at = { x: event.clientX, y: event.clientY };
		if (lands(onMove(dragged, at))) {
			event.preventDefault();
			onDrop(dragged, at);
		}
		end();
	});
	listen("dragend", end);
	// A card that went away during its drag has no `dragend`: the pointer moves again only once it is over.
	listen("pointermove", end, true);
	// A browser ends its drag at Escape by itself; one without a window passes the key on.
	listen(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || dragged === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			end();
		},
		true,
	);
	return () => {
		end();
		listeners.abort();
	};
}

function isSame(a: Dragging, b: Dragging): boolean {
	return a.item === b.item && samePlan(a.landing, b.landing) && a.day?.getTime() === b.day?.getTime();
}
