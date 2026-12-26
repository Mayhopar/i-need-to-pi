// Asking for the folder window from the page, once for each part that asks: the window goes when the part does.

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type PlainAccess, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { FolderWindow } from "./own.ts";

/**
 * Asks for the window with `ask` as soon as it can and tells `answered` how it ended; `noWindow` too for a reader who
 * may not ask. Returns why the ask was refused, once it was.
 */
export function useFolderWindow<T>(
	ask: (window: PlainAccess<typeof FolderWindow>, ctx: Context) => Promise<T>,
	answered: (answer: T | { readonly kind: "noWindow" }) => void,
): string | undefined {
	const held = useHeld(FolderWindow, {}, []);
	const window = held.kind === "ready" ? held.held.plain : undefined;
	const none = held.kind === "unavailable" || held.kind === "failed";
	const { overlap, error } = useAction(window);
	const asks = useEffectEvent(ask);
	const answers = useEffectEvent(answered);
	useEffect(() => {
		if (none) return answers({ kind: "noWindow" });
		if (window === undefined) return;
		const gone = new AbortController();
		void overlap((ctx) => asks(window, withAbortSignal(gone.signal, ctx))).then((answer) => {
			if (!gone.signal.aborted && answer.kind === "done") answers(answer.value);
		});
		return () => gone.abort();
	}, [window, none, overlap]);
	return error;
}
