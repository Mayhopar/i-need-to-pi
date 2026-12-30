// The hours at the left of the days. After `TimeAxis.tsx` of the owner's Calendar app.

import styles from "./grid.module.css";

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);

export function Axis() {
	return (
		<div className={styles.axis} data-calendar-axis="">
			{HOURS.map((label) => (
				<div className={styles.hour} key={label}>
					<span className={styles.label}>{label}</span>
				</div>
			))}
			<div className={styles.foot}>
				<span className={styles.label}>24:00</span>
			</div>
		</div>
	);
}

/** The lines of the hours in a day's column, as high as the axis. */
export function Hours() {
	return (
		<>
			{HOURS.map((label) => (
				<div className={styles.hour} key={label} />
			))}
			<div className={styles.foot} />
		</>
	);
}
