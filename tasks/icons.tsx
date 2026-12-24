// The board's icons: Lucide's, drawn as Framelift draws Pi's (thin outlines on a 24 grid). One per column, the flag
// a priority carries, and the play of Start session.

import type { Column } from "./cards.ts";

function Icon({ paths }: { readonly paths: readonly string[] }) {
	return (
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
			{paths.map((d) => (
				<path d={d} key={d} />
			))}
		</svg>
	);
}

/** Lucide's circle, as a path. */
const CIRCLE = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z";

/** Lucide's circle-dashed, circle-dot, circle-alert, eye and circle-check. */
const COLUMN_PATHS: Readonly<Record<Column, readonly string[]>> = {
	backlog: [
		"M10.1 2.182a10 10 0 0 1 3.8 0",
		"M13.9 21.818a10 10 0 0 1-3.8 0",
		"M17.609 3.721a10 10 0 0 1 2.69 2.7",
		"M2.182 13.9a10 10 0 0 1 0-3.8",
		"M20.279 17.609a10 10 0 0 1-2.7 2.69",
		"M21.818 10.1a10 10 0 0 1 0 3.8",
		"M3.721 6.391a10 10 0 0 1 2.7-2.69",
		"M6.391 20.279a10 10 0 0 1-2.69-2.7",
	],
	"in-progress": [CIRCLE, "M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"],
	blocked: [CIRCLE, "M12 8v4", "M12 16h.01"],
	review: [
		"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
		"M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
	],
	done: [CIRCLE, "m9 12 2 2 4-4"],
};

/** A column's mark. */
export const ColumnIcon = ({ column }: { readonly column: Column }) => <Icon paths={COLUMN_PATHS[column]} />;

/** Lucide's flag. */
export const FlagIcon = () => (
	<Icon paths={["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"]} />
);

/** Lucide's play. */
export const PlayIcon = () => <Icon paths={["M5 3l14 9-14 9V3z"]} />;
