// The calendar's icons: Lucide's, drawn as the task board draws its own (thin outlines on a 24 grid).

function Icon({ paths, stroke = 1.5 }: { readonly paths: readonly string[]; readonly stroke?: number }) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={stroke}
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
export const ChevronIcon = ({ stroke }: { readonly stroke?: number }) => (
	<Icon paths={["m6 9 6 6 6-6"]} {...(stroke === undefined ? {} : { stroke })} />
);

// The header's, as heavy as in the owner's Calendar app.

/** Lucide's chevron-left. */
export const ChevronLeftIcon = () => <Icon paths={["m15 18-6-6 6-6"]} stroke={2} />;

/** Lucide's chevron-right. */
export const ChevronRightIcon = () => <Icon paths={["m9 18 6-6-6-6"]} stroke={2} />;

/** Lucide's chevrons-left. */
export const ChevronsLeftIcon = () => <Icon paths={["m11 17-5-5 5-5", "m18 17-5-5 5-5"]} stroke={2} />;

/** Lucide's chevrons-right. */
export const ChevronsRightIcon = () => <Icon paths={["m6 17 5-5-5-5", "m13 17 5-5-5-5"]} stroke={2} />;

/** Lucide's panel-left: the list beside the calendar. */
export const PanelLeftIcon = () => (
	<Icon paths={["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M9 3v18"]} />
);

/** Lucide's panel-right: the list at its right. */
export const PanelRightIcon = () => (
	<Icon paths={["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M15 3v18"]} />
);

/** Lucide's panel-top: the list over it. */
export const PanelTopIcon = () => (
	<Icon paths={["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M3 9h18"]} />
);

/** Lucide's grip-vertical, its dots drawn by the line's round ends: what is dragged by it. */
export const GripIcon = () => (
	<Icon paths={["M9 5h.01", "M9 12h.01", "M9 19h.01", "M15 5h.01", "M15 12h.01", "M15 19h.01"]} stroke={2.5} />
);

/** Lucide's panel-bottom: the list below it. */
export const PanelBottomIcon = () => (
	<Icon paths={["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M3 15h18"]} />
);

/** Lucide's check. */
export const CheckIcon = () => <Icon paths={["M20 6 9 17l-5-5"]} stroke={2} />;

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
