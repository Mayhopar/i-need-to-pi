// The strip's icons: Lucide's, drawn as Framelift draws Pi's (thin outlines on a 24 grid).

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

/** Lucide's file-diff. */
export const UncommittedIcon = () => (
	<Icon paths={["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M9 10h6", "M12 13V7", "M9 17h6"]} />
);

/** Lucide's arrow-up. */
export const AheadIcon = () => <Icon paths={["m5 12 7-7 7 7", "M12 19V5"]} />;
