// The graph's icons: Lucide's (ISC, see THIRD-PARTY-NOTICES.md), drawn as the bundle's other plugins draw theirs (thin
// outlines on a 24 grid), their circles and boxes as paths. A node's type is said by its icon and its place, never by
// a color: color is the status's alone.

import type { GraphNode, NodeKind, ToolLook } from "./model.ts";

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

/** Lucide's workflow: the app's and the pane's icon, and the root's. */
const WORKFLOW = [
	"M5 3h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
	"M7 11v4a2 2 0 0 0 2 2h4",
	"M15 13h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z",
];
/** Lucide's folder. */
const FOLDER = [
	"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
];
/** Lucide's message-square. */
const MESSAGE = [
	"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",
];
/** Lucide's zap. */
const ZAP = [
	"M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z",
];
/** Lucide's terminal. */
const TERMINAL = ["M12 19h8", "m4 17 6-6-6-6"];
/** Lucide's file-pen-line. */
const FILE_PEN = [
	"M14.364 13.634a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506l4.013-4.009a1 1 0 0 0-3.004-3.004z",
	"M14.487 7.858A1 1 0 0 1 14 7V2",
	"M20 19.645V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l2.516 2.516",
	"M8 18h1",
];
/** Lucide's search. */
const SEARCH = ["m21 21-4.34-4.34", "M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0"];
/** Lucide's globe. */
const GLOBE = [
	"M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0",
	"M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20",
	"M2 12h20",
];
/** Lucide's bot. */
const BOT = [
	"M12 8V4H8",
	"M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
	"M2 14h2",
	"M20 14h2",
	"M15 13v2",
	"M9 13v2",
];
/** Lucide's braces. */
const BRACES = [
	"M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1",
	"M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1",
];
/** Lucide's wrench. */
const WRENCH = [
	"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z",
];
/** Lucide's ellipsis. */
const ELLIPSIS = [
	"M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0",
	"M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0",
	"M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0",
];

const BY_KIND: Readonly<Record<NodeKind, readonly string[]>> = {
	root: WORKFLOW,
	project: FOLDER,
	session: MESSAGE,
	turn: ZAP,
	tool: WRENCH,
	subagent: BOT,
	more: ELLIPSIS,
};

const BY_LOOK: Readonly<Record<ToolLook, readonly string[]>> = {
	shell: TERMINAL,
	edit: FILE_PEN,
	read: SEARCH,
	web: GLOBE,
	script: BRACES,
	agent: BOT,
	tool: WRENCH,
};

/** The app's and the pane's icon. */
export const GraphIcon = () => <Icon paths={WORKFLOW} />;

/** A node's icon: its kind's, a tool call's by what it does. */
export function NodeIcon({ node }: { readonly node: Pick<GraphNode, "kind" | "look"> }) {
	return <Icon paths={node.kind === "tool" && node.look !== null ? BY_LOOK[node.look] : BY_KIND[node.kind]} />;
}

/** Lucide's chevron-right and chevron-left: a card's expand and collapse. */
export const ExpandIcon = () => <Icon paths={["m9 18 6-6-6-6"]} />;
export const CollapseIcon = () => <Icon paths={["m15 18-6-6 6-6"]} />;

/** Lucide's x. */
export const CloseIcon = () => <Icon paths={["M18 6 6 18", "m6 6 12 12"]} />;
