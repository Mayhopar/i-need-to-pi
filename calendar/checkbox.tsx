// A task's checkbox on its block. After `EventCheckbox.tsx` of the owner's Calendar app: drawn in the block's ink, faint
// until it is hovered; ticked it is filled with the ink, and the tick has the block's colour.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./grid.module.css";
import { messages } from "./messages.ts";

export function Checkbox({
	checked,
	title,
	onToggle,
}: {
	readonly checked: boolean;
	/** The task's title. */
	readonly title: string;
	readonly onToggle: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		// biome-ignore lint/a11y/useSemanticElements: an input can't hold the tick, and his is a button too.
		<button
			aria-checked={checked}
			aria-label={`${t("markDone")}: ${title}`}
			className={styles.check}
			data-calendar-check=""
			onClick={(event) => {
				event.stopPropagation();
				onToggle();
			}}
			// Its press is its own: it neither selects the block nor drags it.
			onDoubleClick={(event) => event.stopPropagation()}
			onPointerDown={(event) => event.stopPropagation()}
			role="checkbox"
			title={t("markDone")}
			type="button"
		>
			{checked ? (
				<svg aria-hidden="true" viewBox="0 0 12 12">
					<path d="M2.5 6.2 L5 8.6 L9.5 3.4" />
				</svg>
			) : null}
		</button>
	);
}
