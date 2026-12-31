// A press that becomes a drag, from the pointer going down to its release, and what is under the pointer meanwhile. After
// `useDragController.ts` and `calendarDom.ts` of the owner's Calendar app, but that the pointer is captured when the
// press becomes a drag and not before: with the capture the click goes to the page's root, and a press would select
// nothing.

import { dayOf } from "./dates.ts";
import type { Target } from "./drop.ts";
import { minutesUnder } from "./geometry.ts";
import { type Activation, hasTravelled, holdToArmMs } from "./gesture.ts";
import grid from "./grid.module.css";
import month from "./month.module.css";

/** A place in the window. */
export type Point = { readonly x: number; readonly y: number };

export type Gesture = {
	/** What a move makes of a press that is no drag yet. */
	readonly verdict: (pointerType: string, dx: number, dy: number, elapsedMs: number) => Activation;
	/** A finger held long enough to pick up what it is on, at a point. It is dragged once it moves; let go before, it stays. */
	readonly onHold?: (at: Point) => void;
	/** The drag starts, or goes on, at a point; also when something scrolled under it. */
	readonly onMove: (at: Point) => void;
	/** It was let go at a point. */
	readonly onDrop: (at: Point) => void;
	/** Nothing is dragged any more: dropped, ended by Escape or taken by the browser. After `onDrop`. */
	readonly onEnd: () => void;
	/** The pointer's look while it drags: the page's root has it by then, not what was pressed. */
	readonly cursor?: string;
};

/** Follows the pointer of `press` (a `pointerdown`) until it is released; answers what lets go of it at once. */
export function followPress(
	press: PointerEvent,
	{ verdict, onHold, onMove, onDrop, onEnd, cursor = "" }: Gesture,
): () => void {
	const { pointerId, pointerType, timeStamp } = press;
	const start: Point = { x: press.clientX, y: press.clientY };
	/** Where the pointer is; `held`: where it was when a finger had held long enough. */
	let [last, held] = [start, start];
	/** `over`: ended by Escape, its button still down. */
	let state: "pressed" | "held" | "dragging" | "over" = "pressed";
	const listeners = new AbortController();
	const listen = <Type extends keyof WindowEventMap>(type: Type, listener: (event: WindowEventMap[Type]) => void) =>
		window.addEventListener(type, listener, { capture: true, passive: false, signal: listeners.signal });

	const arm = (as: "held" | "dragging") => {
		state = as;
		document.documentElement.style.cursor = cursor;
		try {
			// The root outlives whatever was pressed, which may be drawn anew or go away during the drag.
			document.documentElement.setPointerCapture(pointerId);
		} catch {
			// The pointer is gone already: its end follows.
		}
	};
	// Where holding picks nothing up, a finger drags as a mouse does.
	const holdMs = onHold === undefined ? null : holdToArmMs(pointerType);
	const hold =
		holdMs === null
			? undefined
			: setTimeout(() => {
					arm("held");
					held = last;
					onHold?.(last);
				}, holdMs);
	const stop = () => {
		clearTimeout(hold);
		listeners.abort();
	};
	const end = () => {
		if (state === "held" || state === "dragging") {
			document.documentElement.style.cursor = "";
			onEnd();
		}
		state = "over";
	};

	listen("pointermove", (event) => {
		if (event.pointerId !== pointerId) return;
		// Released where the page did not hear it.
		if (event.buttons === 0) {
			end();
			stop();
			return;
		}
		last = { x: event.clientX, y: event.clientY };
		if (state === "pressed") {
			const next = verdict(pointerType, last.x - start.x, last.y - start.y, event.timeStamp - timeStamp);
			if (next === "abort") stop();
			if (next !== "arm") return;
			arm("dragging");
		}
		if (state === "held" && hasTravelled(last.x - held.x, last.y - held.y)) state = "dragging";
		if (state === "dragging") onMove(last);
	});
	// A wheel moves the days under a pointer that rests, and the browser may not say so with a move.
	listen("scroll", () => {
		if (state === "dragging") onMove(last);
	});
	listen("pointerup", (event) => {
		if (event.pointerId !== pointerId) return;
		if (state !== "pressed") swallowClick();
		if (state === "dragging") onDrop({ x: event.clientX, y: event.clientY });
		end();
		stop();
	});
	listen("pointercancel", (event) => {
		if (event.pointerId !== pointerId) return;
		end();
		stop();
	});
	listen("keydown", (event) => {
		if (event.key !== "Escape" || (state !== "held" && state !== "dragging")) return;
		event.preventDefault();
		event.stopPropagation();
		end();
	});
	if (pointerType === "touch") {
		// `touch-action` is settled when the finger goes down: this alone keeps the page from scrolling with the drag. The
		// lifted finger is no tap either.
		for (const type of ["touchmove", "touchend"] as const)
			listen(type, (event) => {
				if (state !== "pressed" && event.cancelable) event.preventDefault();
			});
		// A held finger asks for a menu too.
		listen("contextmenu", (event) => event.preventDefault());
	}
	return () => {
		end();
		stop();
	};
}

/** The end of a drag is no press on what is under it. That one click alone: on a busy page the next may beat the timer. */
function swallowClick() {
	const swallow = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
	};
	window.addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => window.removeEventListener("click", swallow, true));
}

/**
 * What is under `at` in `root` that takes a drop. All that lies there is looked through, not only what is on top. The
 * strip takes none, nor do the hours under it.
 */
export function targetAt(root: Element, { x, y }: Point): Target | undefined {
	const inStack = finder(root, { x, y });
	const menu = inStack("[data-calendar-menu]");
	if (menu !== undefined)
		return { kind: "menu", section: inStack('[data-calendar-section="toPlan"]') ? "toPlan" : "planned" };
	const column = inStack("[data-calendar-day]");
	const key = column?.getAttribute("data-calendar-day");
	if (!column || !key || inStack(`.${grid.strip}`)) return undefined;
	const day = dayOf(key);
	return column.closest('[data-calendar-view="month"]')
		? { kind: "day", day }
		: { kind: "time", day, minutes: minutesIn(column, y) };
}

/** The minutes at the height `y` of the window in a day's `column`. */
export function minutesIn(column: Element, y: number): number {
	return minutesUnder(y - column.getBoundingClientRect().top);
}

/** How near the edge of what scrolls, in pixels, a drag scrolls it, and how fast at the edge, in pixels a second. */
const EDGE = 40;
const SPEED = 700;

/** Scrolls the days under `at` when it is near their upper or lower edge, `ms` long; answers whether they moved. */
export function scrollAt(root: Element, at: Point, ms: number): boolean {
	const inStack = finder(root, at);
	const area = inStack(`.${grid.area}, .${month.month}`);
	if (area === undefined) return false;
	const box = area.getBoundingClientRect();
	// Under the strip, or a month's weekdays, nothing is seen: the edge is theirs.
	const top = box.top + (Number.parseFloat(getComputedStyle(area).scrollPaddingBlockStart) || 0);
	const near = (distance: number) => Math.min(1, Math.max(0, 1 - distance / EDGE));
	const pull = near(box.bottom - at.y) - near(at.y - top);
	const before = area.scrollTop;
	area.scrollTop += (pull * SPEED * ms) / 1000;
	return area.scrollTop !== before;
}

/** Looks for what matches a selector among all that lies at a point, from the front to the back, inside `root`. */
function finder(root: Element, { x, y }: Point): (selector: string) => Element | undefined {
	const stack = document.elementsFromPoint(x, y).filter((element) => root.contains(element));
	return (selector) => {
		for (const element of stack) {
			const match = element.closest(selector);
			if (match !== null && root.contains(match)) return match;
		}
		return undefined;
	};
}
