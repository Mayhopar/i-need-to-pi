// The pig: its nose where every icon beside it is an outline, and the painting where there is room for it.

import awake from "./assets/pig.webp?url";
import dim from "./assets/pig-dim.webp?url";
import styles from "./pig.module.css";

/** The plugin's icon: the painting's snout, drawn as Lucide draws (thin outlines on a 24 grid). */
export const PigIcon = () => (
	<svg
		aria-hidden="true"
		fill="none"
		height="1em"
		stroke="currentColor"
		strokeLinecap="round"
		strokeLinejoin="round"
		strokeWidth="1.5"
		viewBox="0 0 24 24"
		width="1em"
	>
		<path d="M12 4.5C7.75 4.5 2 9.5 2 14.25C2 17.5 4 19.5 7.25 19.5C9.25 19.5 10 18.5 12 18.5C14 18.5 14.75 19.5 16.75 19.5C20 19.5 22 17.5 22 14.25C22 9.5 16.25 4.5 12 4.5Z" />
		<path d="M9 10C11 10.75 9 16.25 7 15.5C5 14.75 7 9.25 9 10ZM15 10C13 10.75 15 16.25 17 15.5C19 14.75 17 9.25 15 10Z" />
	</svg>
);

/** The pig where there is nothing else to see: its eyes light up as it comes, then glow. */
export function PigFace() {
	return (
		<span aria-hidden="true" className={styles.face}>
			<img alt="" src={dim} />
			<img alt="" className={styles.eyes} src={awake} />
		</span>
	);
}
