// Talk's icons: Lucide's, drawn as Framelift draws Pi's (thin outlines on a 24 grid).

function icon(paths: readonly string[]) {
	return function Icon() {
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
	};
}

/** Lucide's message-circle, plus, ellipsis and forward. */
export const TalkIcon = icon([
	"M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719",
]);
export const PlusIcon = icon(["M5 12h14", "M12 5v14"]);
export const MoreIcon = icon(["M12 12h.01", "M19 12h.01", "M5 12h.01"]);
export const PassIcon = icon(["m15 17 5-5-5-5", "M4 18v-2a4 4 0 0 1 4-4h12"]);
