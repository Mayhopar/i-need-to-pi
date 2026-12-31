// When a press becomes a drag, with nothing of Pi in it. After `dragGesture.ts` of the owner's Calendar app: a press
// has to last a little and travel a little, so that a quick click never turns into a drag.

const DRAG_PX = 5;
const DRAG_MS = 150;
/** How long a finger holds to pick something up: a tap or a flick is over before. */
const HOLD_MS = 450;
/** A finger that moves this far while it holds is scrolling. */
const HOLD_SLOP_PX = 10;

/** `wait`: not a drag yet; `arm`: it is one now; `abort`: the finger scrolls, let it. */
export type Activation = "wait" | "arm" | "abort";

/**
 * How long a press of this pointer holds still to become a drag, or `null` when travel makes it one. Only a finger
 * holds: the swipe that would make its drag is how it scrolls.
 */
export function holdToArmMs(pointerType: string): number | null {
	return pointerType === "touch" ? HOLD_MS : null;
}

/** Whether a finger that held has moved since: what it holds is dragged only then, and let go as it was before. */
export function hasTravelled(dx: number, dy: number): boolean {
	return Math.hypot(dx, dy) >= DRAG_PX;
}

/** What a press that is no drag yet does on a move. A touch is armed by its timer (`holdToArmMs`), never here. */
export function activationVerdict(pointerType: string, dx: number, dy: number, elapsedMs: number): Activation {
	if (holdToArmMs(pointerType) !== null) return Math.hypot(dx, dy) < HOLD_SLOP_PX ? "wait" : "abort";
	return hasTravelled(dx, dy) && elapsedMs >= DRAG_MS ? "arm" : "wait";
}

/** As `activationVerdict`, for a handle that does nothing but be dragged: any pointer takes it at once. */
export function handleVerdict(_pointerType: string, dx: number, dy: number): Activation {
	return hasTravelled(dx, dy) ? "arm" : "wait";
}

/** Pixels an edge is dragged before it resizes: a press on it is a press on the block. */
const RESIZE_PX = 4;

/** As `activationVerdict`, for an edge: only a mouse or a pen takes one, and at once. */
export function resizeVerdict(_pointerType: string, _dx: number, dy: number): Activation {
	return Math.abs(dy) >= RESIZE_PX ? "arm" : "wait";
}
