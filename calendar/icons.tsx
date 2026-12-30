// The calendar's icons: Lucide's, drawn as the task board draws its own (thin outlines on a 24 grid).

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

/** Lucide's list-todo: a task. */
export const TaskIcon = () => (
	<Icon
		paths={[
			"M4 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z",
			"m3 17 2 2 4-4",
			"M13 5h8",
			"M13 12h8",
			"M13 19h8",
		]}
	/>
);

/** Lucide's clock: an automation. */
export const AutomationIcon = () => <Icon paths={["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M12 6v6l4 2"]} />;

/** Lucide's chevron-down. */
export const ChevronIcon = () => <Icon paths={["m6 9 6 6 6-6"]} />;

/** Lucide's plus. */
export const PlusIcon = () => <Icon paths={["M5 12h14", "M12 5v14"]} />;

/** Lucide's calendar-x-2: off the calendar. */
export const UnplanIcon = () => (
	<Icon
		paths={[
			"M8 2v4",
			"M16 2v4",
			"M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8",
			"M3 10h18",
			"m17 22 5-5",
			"m17 17 5 5",
		]}
	/>
);
