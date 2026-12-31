// The dashed preview of a drop on one day of the hour grid, as large as what would lie there. After `DropPreviewBox` in
// `DayColumn.tsx` of the owner's Calendar app: under the blocks, a task's in the accent, an automation's in its own
// colour as his Google events'.

import type { CSSProperties } from "react";
import { fillOf } from "./color.ts";
import styles from "./drag.module.css";
import { boxOf, type Plan, segmentsOf } from "./geometry.ts";
import type { Item } from "./items.ts";

export function Preview({
	day,
	kind,
	landing,
}: {
	readonly day: Date;
	readonly kind: Item["kind"];
	readonly landing: Plan;
}) {
	return segmentsOf(landing, [day]).map((part) => (
		<div
			className={styles.preview}
			data-calendar-ghost=""
			key={part.from}
			// Cast: the type of a style has no custom properties.
			style={{ ...boxOf(part), "--calendar-fill": fillOf(kind) } as CSSProperties}
		/>
	));
}
