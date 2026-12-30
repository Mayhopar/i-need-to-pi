// The current time across the days, with its pill at the left. After `CurrentTimeIndicator.tsx` of the owner's Calendar
// app. It lies over the blocks and takes no press.

import type { Ref } from "react";
import { NOW, useInk } from "./color.ts";
import { wallMinutes } from "./dates.ts";
import { yOf } from "./geometry.ts";
import styles from "./grid.module.css";

export function NowLine({ now, ref }: { readonly now: number; readonly ref: Ref<HTMLDivElement> }) {
	const ink = useInk(NOW);
	return (
		<div aria-hidden className={styles.now} data-calendar-now="" ref={ref} style={{ top: yOf(wallMinutes(now)) }}>
			<span className={styles.pill} style={{ color: `rgba(${ink}, 0.95)` }}>
				{new Date(now).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
			</span>
			<span className={styles.line} />
		</div>
	);
}
