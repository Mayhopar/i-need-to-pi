// The panel's side of the browser: asks for its state again and again while somebody can see it, and sends what the person
// does, in order.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type BrowserState, type Command, PINS_MAX, type Reply, SELECTOR_MAX, type Viewport } from "./protocol.ts";

export type Run = (command: Command) => Promise<Reply>;
/** Does something as the person, who has control from then on. */
export type Act = (command: Command, done?: (reply: Reply) => void) => void;

/** Consecutive ones of these behind a slow round trip become one. */
function kindOf(command: Command): "move" | "scroll" | undefined {
	if (command.action === "scroll") return "scroll";
	return command.action === "mouse" && command.event === "move" ? "move" : undefined;
}

function joined(before: Command, now: Command): Command {
	if (before.action !== "scroll" || now.action !== "scroll") return now;
	return { ...now, dx: before.dx + now.dx, dy: before.dy + now.dy };
}

/** What can take as long as a server or a file does. Nothing the person does next waits for it. */
const SLOW: readonly Command["action"][] = ["new", "navigate", "back", "forward", "reload", "upload", "download"];
/** How long the next thing waits for anything else, and one step in the history for the step before. */
const PATIENCE = 400;
const briefly = (under: Promise<unknown>) =>
	Promise.race([under, new Promise<void>((done) => setTimeout(done, PATIENCE))]);

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** `held`: somebody comments, maybe since before this panel, as when a turned phone gets a new one; the page keeps its size. */
export function useBrowser(run: Run, held: boolean) {
	const pane = useRef<HTMLDivElement>(null);
	const [reply, setReply] = useState<Reply>();
	/** Why the server gave no answer. */
	const [trouble, setTrouble] = useState<string>();
	/** Why the last thing the person did failed. */
	const [error, setError] = useState<string>();
	const human = useRef(false);
	/** The tab in front. */
	const front = useRef<string>(undefined);
	const again = useRef<() => void>(undefined);

	// The room for the page goes along with the next ask after it changed. Layout isn't the person's doing: it must neither
	// take over nor keep the browser alive. Not with every ask: two windows on one chat would pull at the page in turns.
	const room = useRef<Viewport>(undefined);
	const tell = useRef(!held);
	function measured({ width, height }: Viewport) {
		if (!width || !height) return;
		const side = (length: number) => Math.min(4096, Math.max(100, Math.round(length)));
		const next = { width: side(width), height: side(height) };
		if (next.width === room.current?.width && next.height === room.current.height) return;
		room.current = next;
		if (still.current) missed.current = true;
		else tell.current = true;
	}

	// While somebody comments the page keeps its size: with another one it would look different, and lose its pins.
	const still = useRef(held);
	const missed = useRef(held);
	// Not at a call of who ends it: a send can end after its panel is gone, and the one there now has to let go.
	useLayoutEffect(() => {
		still.current = held;
		if (held || !missed.current) return;
		missed.current = false;
		tell.current = true;
	}, [held]);
	/** The tabs somebody comments on now: these keep their size also when they come to the front again. */
	const commented = useRef<ReadonlySet<string>>(new Set());
	/** Gives the tab in front the panel's size: a lower room, as another tab's row makes it, would cost its pins. */
	function fitFront() {
		if (still.current && commented.current.has(front.current ?? "")) missed.current = true;
		else tell.current = true;
	}
	/** The elements whose places the panel wants to know, for the pins on them. */
	const pinned = useRef<readonly string[]>([]);

	const ask = useEffectEvent((since?: number) => {
		const size = tell.current ? room.current : undefined;
		tell.current = false;
		// One too long to ask after would cost the whole answer: its pin goes by the scroll.
		const pins = pinned.current.filter(({ length }) => length <= SELECTOR_MAX).slice(0, PINS_MAX);
		return run({ action: "state", since, pane: size, pins });
	});
	const refit = useEffectEvent(fitFront);
	useEffect(() => {
		let closed = false;
		let asking = false;
		let timer: ReturnType<typeof setTimeout>;
		let previous: BrowserState | undefined;
		let failures = 0;
		// One ask at a time. A hidden panel neither streams nor keeps the browser alive.
		async function tick() {
			if (asking || closed) return;
			asking = true;
			const start = performance.now();
			let interval = 250;
			if (!document.hidden && pane.current?.checkVisibility() !== false) {
				try {
					const answer = await ask(previous?.revision);
					if (closed) return;
					failures = 0;
					setTrouble(undefined);
					let next = answer.state;
					human.current = next?.control === "human";
					front.current = next?.active;
					// A tab that came to the front, or none yet: the first page has the panel's size.
					if (next?.active !== previous?.active || !next?.active) refit();
					if (next?.active) {
						interval = 1000 / 15;
						// The last picture stays until there is a new one, also while the server starts them again after a hand-back.
						const same = next.active === previous?.active;
						if (next.frame === undefined && same) next = { ...next, frame: previous?.frame };
						// Without an answer about them the pins stay where they were, or go by the scroll once that changed.
						const rests = next.scroll?.x === previous?.scroll?.x && next.scroll?.y === previous?.scroll?.y;
						if (next.places === undefined && same && rests) next = { ...next, places: previous?.places };
					}
					setReply({ ...answer, state: next });
					previous = next;
				} catch (reason) {
					if (closed) return;
					interval = 1500;
					refit();
					// One lost answer doesn't take the page away.
					if (previous === undefined || ++failures > 1) {
						previous = undefined;
						setTrouble(reasonOf(reason));
					}
				}
			}
			asking = false;
			timer = setTimeout(tick, Math.max(0, interval - (performance.now() - start)));
		}
		again.current = () => {
			clearTimeout(timer);
			void tick();
		};
		void tick();
		return () => {
			closed = true;
			clearTimeout(timer);
		};
	}, []);

	// The takeover, the first press and the keys after it stay in order across the round trips. A page that loads holds up
	// nothing: until it is there, a press is for the one in front, and handing back or another address counts at once.
	const queue = useRef(Promise.resolve());
	const stepping = useRef(Promise.resolve());
	const waiting = useRef<{ command: Command }>(undefined);
	const act: Act = (given, done) => {
		const kind = kindOf(given);
		const last = waiting.current;
		if (kind !== undefined && last !== undefined && kindOf(last.command) === kind) {
			last.command = joined(last.command, given);
			return;
		}
		const entry = { command: given };
		waiting.current = kind === undefined ? undefined : entry;
		if (kind === undefined) setError(undefined);
		queue.current = queue.current
			.then(async () => {
				if (waiting.current === entry) waiting.current = undefined;
				const { command } = entry;
				if (kind === "move" && !human.current) return;
				if (command.action !== "resume" && !human.current) {
					await run({ action: "takeover" });
					human.current = true;
				}
				const step = command.action === "back" || command.action === "forward";
				// Two quick presses on Back are two pages back.
				if (step) await briefly(stepping.current);
				const from = front.current;
				const under = run(command).then(
					(answer) => {
						if (command.action === "resume") human.current = false;
						if (command.action === "fit" || command.action === "new") tell.current = true;
						done?.(answer);
					},
					(reason) => {
						// Of a tab the person has left since, a failure would seem to be about the one in front.
						if (!from || from === front.current) setError(reasonOf(reason));
					},
				);
				if (step) stepping.current = under;
				if (!SLOW.includes(command.action)) await briefly(under);
			})
			.catch((reason) => setError(reasonOf(reason)));
	};

	/** Asks for something without taking over. */
	const look: Act = (command, done) => {
		run(command).then(done, (reason) => setError(reasonOf(reason)));
	};

	return {
		pane,
		measured,
		pinned,
		commented,
		reply,
		trouble,
		error,
		setError,
		act,
		look,
		retry: () => again.current?.(),
	};
}
