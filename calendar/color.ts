// The calendar's fills that carry text, and the ink on them. After `useCssVariable.ts` and `cssColor.ts` of the owner's
// Calendar app.

import { useEffect, useState } from "react";
import styles from "./calendar.module.css";
import { inkChannels, type Rgb } from "./contrast.ts";
import type { Item } from "./items.ts";

export const ACCENT = "var(--calendar-accent)";
export const NOW = "var(--calendar-now)";
const AUTOMATION = "var(--calendar-automation)";

/** The full colour of a kind of item, which its preview and the card under the pointer have. */
export function fillOf(kind: Item["kind"]): string {
	return kind === "task" ? ACCENT : AUTOMATION;
}

/**
 * The ink that reads on `fill` (a CSS colour) as it is painted now, as "r, g, b" for an `rgba()` of any strength; read
 * again when the theme changes.
 */
export function useInk(fill: string): string {
	const [ink, setInk] = useState(() => inkChannels(painted(fill)));
	useEffect(() => {
		const read = () => setInk(inkChannels(painted(fill)));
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

/** The channels of `color`: an element says what its variables come to, a pixel what any notation of it does. */
function painted(color: string): Rgb {
	const probe = document.createElement("span");
	probe.className = styles.colors ?? "";
	probe.style.color = color;
	document.documentElement.append(probe);
	const computed = getComputedStyle(probe).color;
	probe.remove();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1;
	const pixel = canvas.getContext("2d", { willReadFrequently: true });
	if (pixel === null) return [0, 0, 0];
	pixel.fillStyle = computed;
	pixel.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = pixel.getImageData(0, 0, 1, 1).data;
	return [r, g, b];
}
