// The panel's icons: drawn for this plugin by GPT-6.3 Astra, to sit beside the bundle's Lucide icons (thin outlines
// on a 24 grid, a few small solid shapes). The bundle's own work: no third-party notice. "Working" is Pi's own mark.

import type { IconName } from "./words.ts";

/** One icon: its outlines, and the shapes it fills. */
type Drawing = { readonly stroke: readonly string[]; readonly fill: readonly string[] };

const DRAWINGS: Readonly<Record<Exclude<IconName, "working">, Drawing>> = {
	/** A run or a task that ended well: a ring with a tick. */
	done: {
		stroke: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z", "M7.5 12.25l3 3 6-6.5"],
		fill: [],
	},
	/** A run that cannot go on, a worker that is gone: a ring with a bar through it. */
	blocked: {
		stroke: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z", "M5.64 5.64L18.36 18.36"],
		fill: [],
	},
	/** Attention: a run nobody ticks, a quarantined one. */
	warning: {
		stroke: [
			"M10.46 4.4a1.75 1.75 0 0 1 3.08 0l7.5 13.5A1.75 1.75 0 0 1 19.5 20.5h-15a1.75 1.75 0 0 1-1.54-2.6Z",
			"M12 9.25V13",
		],
		fill: ["M12 15.75a1 1 0 1 0 0 2a1 1 0 1 0 0-2Z"],
	},
	/** A run that was stopped or is over: a ring with a square. */
	stopped: {
		stroke: [
			"M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z",
			"M10 8.5h4q1.5 0 1.5 1.5v4q0 1.5-1.5 1.5h-4q-1.5 0-1.5-1.5v-4q0-1.5 1.5-1.5Z",
		],
		fill: [],
	},
	/** A plan nobody started, a worker being started: a broken ring. */
	planned: {
		stroke: [
			"M7.23 4.37a9 9 0 0 1 9.54 0",
			"M19.63 7.23a9 9 0 0 1 0 9.54",
			"M16.77 19.63a9 9 0 0 1-9.54 0",
			"M4.37 16.77a9 9 0 0 1 0-9.54",
		],
		fill: [],
	},
	/** The planning role: a short list. */
	plan: {
		stroke: ["M9 6h11", "M9 12h8", "M9 18h10"],
		fill: [
			"M4.5 4.75a1.25 1.25 0 1 0 0 2.5a1.25 1.25 0 1 0 0-2.5Z",
			"M4.5 10.75a1.25 1.25 0 1 0 0 2.5a1.25 1.25 0 1 0 0-2.5Z",
			"M4.5 16.75a1.25 1.25 0 1 0 0 2.5a1.25 1.25 0 1 0 0-2.5Z",
		],
	},
	/** The building role: a wrench. */
	build: {
		stroke: [
			"M10.5 10.25A5.5 5.5 0 0 1 17.25 3.5L13.5 7.25l3.25 3.25 3.75-3.75a5.5 5.5 0 0 1-6.75 6.75l-6.5 6.75a2.48 2.48 0 0 1-3.5-3.5Z",
		],
		fill: [],
	},
	/** The reviewing role: an eye. */
	review: {
		stroke: ["M2.75 12Q6.5 5.5 12 5.5T21.25 12Q17.5 18.5 12 18.5T2.75 12Z", "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z"],
		fill: [],
	},
	/** The summarising role: a page of lines. */
	summary: {
		stroke: [
			"M7 3h10q2.5 0 2.5 2.5v13Q19.5 21 17 21H7q-2.5 0-2.5-2.5v-13Q4.5 3 7 3Z",
			"M8.25 7.5h7.5",
			"M8.25 12h7.5",
			"M8.25 16.5h4.5",
		],
		fill: [],
	},
	/** The chat's own subagents, as a group: a grid of dots. */
	subagents: {
		stroke: [],
		fill: [
			"M5.25 3.6a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M12 3.6a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M18.75 3.6a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M5.25 10.35a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M12 10.35a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M18.75 10.35a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M5.25 17.1a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M12 17.1a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
			"M18.75 17.1a1.65 1.65 0 1 0 0 3.3a1.65 1.65 0 1 0 0-3.3Z",
		],
	},
	/** A worker gone quiet: a ring with clock hands. */
	quiet: {
		stroke: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z", "M12 6.75V12l3.75 2.25"],
		fill: [],
	},
	/** Progress on the tasks: a ring half filled. */
	tasks: {
		stroke: ["M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z"],
		fill: ["M12 5.75a6.25 6.25 0 0 1 0 12.5Z"],
	},
	/** The pipeline's worktrees: two folders. */
	worktrees: {
		stroke: [
			"M3 9q0-1.5 1.5-1.5H8l2.5 2.5H15.5q1.5 0 1.5 1.5v7.25q0 1.5-1.5 1.5h-11q-1.5 0-1.5-1.5Z",
			"M7 7.5V5q0-1.5 1.5-1.5H12L14.5 6h5Q21 6 21 7.5v7.25q0 1.5-1.5 1.5H17",
		],
		fill: [],
	},
	/** Work not merged yet: a branch that has not come back. */
	unmerged: {
		stroke: [
			"M6.75 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5Z",
			"M6.75 16a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5Z",
			"M18 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5Z",
			"M6.75 8v8M6.75 14C11 11 18 14 18 8",
		],
		fill: [],
	},
};

/** Icon `name`, at the text's size and in its color. */
export function Icon({ name }: { readonly name: Exclude<IconName, "working"> }) {
	const { stroke, fill } = DRAWINGS[name];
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
			{stroke.map((d) => (
				<path d={d} key={d} />
			))}
			{fill.map((d) => (
				<path d={d} fill="currentColor" key={d} stroke="none" />
			))}
		</svg>
	);
}
