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

/** What a press that is no drag yet does on a move. A touch is armed by its timer (`holdToArmMs`), never here. */
export function activationVerdict(pointerType: string, dx: number, dy: number, elapsedMs: number): Activation {
	const travelled = Math.hypot(dx, dy);
	if (holdToArmMs(pointerType) !== null) return travelled < HOLD_SLOP_PX ? "wait" : "abort";
	return travelled >= DRAG_PX && elapsedMs >= DRAG_MS ? "arm" : "wait";
}
