// The calendar's fills that carry text, and the ink on them. After `useCssVariable.ts` and `cssColor.ts` of the owner's
// Calendar app.

import { useEffect, useState } from "react";
import { inkChannels } from "./contrast.ts";
import type { Item } from "./items.ts";

// What `--calendar-accent`, `--calendar-now` and `--calendar-automation` are (calendar.module.css).
export const ACCENT = "var(--semantic-color-background-fill-primary-information)";
export const NOW = "var(--semantic-color-background-fill-primary-negative)";
const AUTOMATION = "var(--semantic-color-border-positive)";

/** The full colour of a kind of item, which its preview and the card under the pointer have. */
export function fillOf(kind: Item["kind"]): string {
	return kind === "task" ? ACCENT : AUTOMATION;
}

/**
 * The ink that reads on `fill` (a CSS colour) as it is painted now, as "r, g, b" for an `rgba()` of any strength; read
 * again when the theme changes.
 */
export function useInk(fill: string): string {
	const [ink, setInk] = useState(() => inkChannels(paintedHex(fill)));
	useEffect(() => {
		const read = () => setInk(inkChannels(paintedHex(fill)));
		read();
		const observer = new MutationObserver(read);
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
		const scheme = window.matchMedia("(prefers-color-scheme: dark)");
		scheme.addEventListener("change", read);
		return () => {
			observer.disconnect();
			scheme.removeEventListener("change", read);
		};
	}, [fill]);
	return ink;
}

/** `color` as "#rrggbb": an element says what its variables come to, a pixel what any notation of it does. */
function paintedHex(color: string): string {
	const probe = document.createElement("span");
	probe.style.color = color;
	document.documentElement.append(probe);
	const computed = getComputedStyle(probe).color;
	probe.remove();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1;
	const pixel = canvas.getContext("2d", { willReadFrequently: true });
	if (pixel === null) return computed;
	pixel.fillStyle = computed;
	pixel.fillRect(0, 0, 1, 1);
	return `#${[...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}
