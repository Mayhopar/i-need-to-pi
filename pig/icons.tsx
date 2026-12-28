// The pig. Small, it is the same painting developed brighter, so it reads as a pig at 16 pixels; large, it is the painting.

import small from "./assets/icon.webp?url";
import awake from "./assets/pig.webp?url";
import dim from "./assets/pig-dim.webp?url";
import styles from "./pig.module.css";

/** The plugin's icon. An `svg`, as every icon beside it is, so whatever sizes those sizes it too. */
export function PigIcon() {
	return (
		<svg aria-hidden="true" className={styles.icon} height="1em" viewBox="0 0 24 24" width="1em">
			<image height="24" href={small} width="24" />
		</svg>
	);
}

/** The pig where there is nothing else to see: its eyes light up as it comes, then glow. */
export function PigFace() {
	return (
		<span aria-hidden="true" className={styles.face}>
			<img alt="" src={dim} />
			<img alt="" className={styles.eyes} src={awake} />
		</span>
	);
}
