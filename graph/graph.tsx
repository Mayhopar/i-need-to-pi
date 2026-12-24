// The graph view: a canvas to pan and zoom, a card per node with lines between them, running work pulsing with moving
// lines into it, a toolbar and a legend over it, and the details of the selected node. Props in, calls out: the app
// (app.tsx) and the pane (pane.tsx) own the data. The view and its controls are bb's Agent Graph's (MIT, Nathan
// Colgate), drawn with Pi's tokens and colored by status alone.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { useCommand } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	memo,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { FitCommand, JumpCommand, ZoomInCommand, ZoomOutCommand } from "./commands.ts";
import styles from "./graph.module.css";
import { CloseIcon, CollapseIcon, ExpandIcon, NodeIcon } from "./icons.tsx";
import {
	centerOn,
	childrenIndex,
	countStatuses,
	FOLD_SUFFIX,
	filterActive,
	fitView,
	type LaidOutNode,
	type Layout,
	layoutGraph,
	NODE_HEIGHT,
	NODE_WIDTH,
	runningAgents,
	UNFOLD_SUFFIX,
	type View,
	zoomAt,
} from "./layout.ts";
import { type GraphNode, isActive, type NodeKind, type NodeStatus, type ToolLook } from "./model.ts";

const STATUS_LABEL: Readonly<Record<NodeStatus, string>> = {
	running: "Running",
	waiting: "Needs you",
	queued: "Queued",
	done: "Done",
	error: "Error",
	interrupted: "Interrupted",
	idle: "Idle",
};

const STATUS_ORDER: readonly NodeStatus[] = ["running", "waiting", "queued", "error", "interrupted", "done", "idle"];

const KIND_LABEL: Readonly<Record<NodeKind, string>> = {
	root: "Overview",
	project: "Project",
	session: "Session",
	turn: "Turn",
	tool: "Tool call",
	subagent: "Subagent",
	more: "Not shown",
};

const LOOK_LABEL: Readonly<Record<ToolLook, string>> = {
	shell: "Shell",
	edit: "File edit",
	read: "Read or search",
	web: "Web",
	script: "Script",
	agent: "Subagents",
	tool: "Other tool",
};

/** Below this width the details would crush the canvas: they lie over its end instead, and below `SLIM` over its foot. */
const NARROW = 900;
const SLIM = 640;

/** The room a bar over the canvas takes beyond its own height: its distance from the edge, and air below it. */
const BAR_ROOM = 24;

/** The most one wheel event zooms by, in its own units (see the wheel's handler). */
const WHEEL_MAX = 25;

/** Something a node's details offer, and its double-click does (the first one). */
export type NodeAction = { readonly label: string; readonly run: () => void };

/** What the view takes (see the file's head). */
export type GraphViewProps = {
	/** The nodes to draw; null: not read yet. */
	readonly nodes: readonly GraphNode[] | null;
	/** Why they could not be read, in the reader's words. */
	readonly error: string | null;
	/** What to say with nothing to draw. */
	readonly empty: string;
	/** In a side pane: the legend starts closed, the details lie over the canvas, a fit may shrink further. */
	readonly compact: boolean;
	/** What `node` offers, the first one its double-click too; none: nothing. */
	readonly actionsOf: (node: GraphNode) => readonly NodeAction[];
	/** Controls of the placing view, first in the toolbar. */
	readonly toolbar?: ReactNode;
	/** A quiet line of the placing view's in the legend (how much is shown). */
	readonly note?: string | undefined;
};

/** How long `ms` is, in words short enough for a card. */
function duration(ms: number): string {
	if (ms < 1000) return `${ms}ms`;
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** The time, each second while `ticking`: for the details of work going on, never for reading data. */
function useNow(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}

function Dot({ status }: { readonly status: NodeStatus }) {
	return <span aria-hidden="true" className={styles.dot} data-graph-status={status} />;
}

const Card = memo(function Card({
	item,
	selected,
	opens,
	onSelect,
	onToggle,
	onOpen,
}: {
	readonly item: LaidOutNode;
	readonly selected: boolean;
	readonly opens: boolean;
	readonly onSelect: (item: LaidOutNode) => void;
	readonly onToggle: (item: LaidOutNode) => void;
	readonly onOpen: (item: LaidOutNode) => void;
}) {
	const { node, childCount, collapsed, hidden } = item;
	const hiddenActive = (hidden.running ?? 0) + (hidden.waiting ?? 0) + (hidden.queued ?? 0);
	const fold = node.kind === "more";
	return (
		<div
			className={styles.node}
			data-graph-status={node.kind === "root" || node.kind === "project" ? undefined : node.status}
			style={{ inlineSize: NODE_WIDTH, blockSize: NODE_HEIGHT, transform: `translate(${item.x}px, ${item.y}px)` }}
		>
			{/* biome-ignore lint/a11y/useSemanticElements: a card holds a button of its own (the chevron), which a button may not. */}
			<div
				aria-label={`${KIND_LABEL[node.kind]}: ${node.label}, ${STATUS_LABEL[node.status]}`}
				aria-pressed={selected}
				className={styles.card}
				data-graph-kind={node.kind}
				data-graph-node={node.id}
				data-graph-selected={selected ? "" : undefined}
				data-graph-status={node.status}
				onClick={() => onSelect(item)}
				onDoubleClick={opens ? () => onOpen(item) : undefined}
				onKeyDown={(event) => {
					if (event.target !== event.currentTarget) return;
					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						onSelect(item);
					}
				}}
				onPointerDown={(event) => event.stopPropagation()}
				role="button"
				tabIndex={0}
				title={
					fold
						? node.label
						: `${node.label}\n${STATUS_LABEL[node.status]}${opens ? " · double-click to open" : ""}`
				}
			>
				<span className={styles.glyph}>
					<NodeIcon node={node} />
				</span>
				<span className={styles.words}>
					<span className={styles.label}>{node.label}</span>
					<span className={styles.sublabel}>{node.sublabel ?? KIND_LABEL[node.kind]}</span>
				</span>
				{node.status === "running" && node.kind !== "root" && node.kind !== "project" ? (
					<WorkingMark className={styles.working} working />
				) : null}
				{childCount > 0 ? (
					<button
						aria-expanded={!collapsed}
						aria-label={
							collapsed ? `Expand ${childCount} ${childCount === 1 ? "child" : "children"}` : "Collapse"
						}
						className={styles.fold}
						onClick={(event) => {
							event.stopPropagation();
							onToggle(item);
						}}
						onDoubleClick={(event) => event.stopPropagation()}
						onPointerDown={(event) => event.stopPropagation()}
						type="button"
					>
						{collapsed ? (
							<>
								{hiddenActive > 0 ? <Dot status="running" /> : null}
								{childCount}
								<ExpandIcon />
							</>
						) : (
							<CollapseIcon />
						)}
					</button>
				) : null}
			</div>
		</div>
	);
});

const Edges = memo(function Edges({ layout }: { readonly layout: Layout }) {
	return (
		<svg aria-hidden="true" className={styles.edges} height={layout.height} width={layout.width}>
			{layout.edges.map((edge) => {
				const x1 = edge.from.x + NODE_WIDTH;
				const y1 = edge.from.y + NODE_HEIGHT / 2;
				const x2 = edge.to.x;
				const y2 = edge.to.y + NODE_HEIGHT / 2;
				const middle = (x1 + x2) / 2;
				const { status } = edge.to.node;
				return (
					<path
						className={styles.edge}
						d={`M${x1},${y1} C${middle},${y1} ${middle},${y2} ${x2},${y2}`}
						data-graph-live={isActive(status) ? "" : undefined}
						data-graph-status={status}
						key={edge.id}
					/>
				);
			})}
		</svg>
	);
});

function Details({
	node,
	childCount,
	actions,
	over,
	onClose,
	onAct,
}: {
	readonly node: GraphNode;
	readonly childCount: number;
	readonly actions: readonly NodeAction[];
	/** Where the details lie over the canvas: its end, its foot (a slim view), or beside it (none). */
	readonly over: "end" | "foot" | undefined;
	readonly onClose: () => void;
	readonly onAct: (action: NodeAction) => void;
}) {
	const active = isActive(node.status);
	const now = useNow(active && node.startedAt !== null);
	const end = node.completedAt ?? (active ? now : null);
	const took = node.startedAt === null || end === null ? null : duration(Math.max(0, end - node.startedAt));
	const meta = Object.entries(node.meta).filter(([, value]) => value !== "");
	return (
		<aside aria-label="Node details" className={styles.details} data-graph-details="" data-graph-over={over}>
			<header className={styles.detailsHead}>
				<span className={styles.glyph} data-graph-status={node.status}>
					<NodeIcon node={node} />
				</span>
				<div className={styles.words}>
					<p className={styles.kind}>
						{node.kind === "tool" && node.look !== null
							? `Tool call · ${LOOK_LABEL[node.look]}`
							: KIND_LABEL[node.kind]}
					</p>
					<h2>{node.label}</h2>
				</div>
				<IconButton aria-label="Close details" onClick={onClose}>
					<CloseIcon />
				</IconButton>
			</header>
			<div className={styles.detailsBody}>
				<div className={styles.facts}>
					<strong>
						<Dot status={node.status} />
						{STATUS_LABEL[node.status]}
					</strong>
					{took === null ? null : <span>{took}</span>}
					{node.startedAt === null ? null : <span>started {new Date(node.startedAt).toLocaleTimeString()}</span>}
					{childCount > 0 ? (
						<span>
							{childCount} {childCount === 1 ? "child" : "children"}
						</span>
					) : null}
				</div>
				{node.sublabel === null ? null : <div className={styles.kind}>{node.sublabel}</div>}
				{meta.length > 0 ? (
					<dl className={styles.meta}>
						{meta.map(([key, value]) => (
							<div key={key} style={{ display: "contents" }}>
								<dt>{key}</dt>
								<dd>{value}</dd>
							</div>
						))}
					</dl>
				) : null}
				{node.input === null ? null : (
					<section className={styles.block}>
						<h3>{node.kind === "turn" ? "Prompt" : node.kind === "subagent" ? "Task" : "Input"}</h3>
						<pre>{node.input}</pre>
					</section>
				)}
				{node.output === null ? null : (
					<section className={styles.block}>
						<h3>{node.kind === "tool" ? "Output" : "Latest reply"}</h3>
						<pre>{node.output}</pre>
					</section>
				)}
			</div>
			{actions.length > 0 ? (
				<footer className={styles.detailsFoot}>
					{actions.map((action, at) => (
						<Button
							hierarchy={at === 0 ? "primary" : "secondary"}
							key={action.label}
							onClick={() => onAct(action)}
						>
							{action.label}
						</Button>
					))}
				</footer>
			) : null}
		</aside>
	);
}

/** Safari's pinch: its own event, with the scale since the gesture began. */
type GestureEvent = Event & { readonly scale: number; readonly clientX: number; readonly clientY: number };

/** The graph view (see the file's head). */
export function GraphView({ nodes: all, error, empty, compact, actionsOf, toolbar, note }: GraphViewProps) {
	const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [activeOnly, setActiveOnly] = useState(false);
	const [view, setView] = useState<View>({ x: 24, y: 24, scale: 1 });
	const [narrow, setNarrow] = useState(false);
	const [slim, setSlim] = useState(false);
	// Whether the view is still the fit's: a resize of the frame fits again until the person pans or zooms.
	const auto = useRef(true);
	const root = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLDivElement>(null);
	const fitted = useRef(false);
	const drag = useRef<{ x: number; y: number; viewX: number; viewY: number } | null>(null);
	const moved = useRef(false);
	const jumps = useRef(0);
	const bars = useRef<{ top: HTMLElement | null; foot: HTMLElement | null }>({ top: null, foot: null });

	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			setNarrow(entry.contentRect.width < NARROW);
			setSlim(entry.contentRect.width < SLIM);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	const nodes = useMemo(() => (all === null ? [] : activeOnly ? filterActive(all) : all), [all, activeOnly]);
	const layout = useMemo(() => layoutGraph(nodes, overrides), [nodes, overrides]);
	const selected = layout.nodes.find((item) => item.node.id === selectedId) ?? null;
	const counts = useMemo(() => countStatuses(all ?? []), [all]);
	const agents = useMemo(() => runningAgents(nodes), [nodes]);

	const frame = () => {
		const element = canvas.current;
		return element === null ? null : { width: element.clientWidth, height: element.clientHeight };
	};

	const fit = useCallback(() => {
		const element = canvas.current;
		if (element === null || layout.nodes.length === 0) return;
		auto.current = true;
		// Too big to show whole: frame the newest running call (the end of the line into it), else the newest agent at
		// work, else the newest node.
		const newest = [...layout.nodes].reverse();
		const focus =
			newest.find((item) => item.node.status === "running" && item.childCount === 0) ??
			newest.find(({ node }) => agents.has(node.id)) ??
			newest[0];
		setView(
			fitView(
				layout,
				{ width: element.clientWidth, height: element.clientHeight },
				focus === undefined ? null : focus,
				compact ? 0.55 : 0.6,
				// What the bars over the canvas take as they are now: a pane's toolbar wraps onto a second row.
				{
					top: (bars.current.top?.offsetHeight ?? 32) + BAR_ROOM,
					foot: (bars.current.foot?.offsetHeight ?? 32) + BAR_ROOM,
				},
			),
		);
	}, [layout, agents, compact]);

	// The frame changed its size (a session opened beside, the pane dragged wider): fitted again while the view is
	// the fit's own.
	const refit = useEffectEvent(() => {
		if (fitted.current && auto.current) fit();
	});
	useEffect(() => {
		const element = canvas.current;
		if (element === null) return;
		let first = true;
		const observer = new ResizeObserver(() => {
			if (first) first = false;
			else refit();
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	// Fitted once, when the first nodes arrive; after that the view is the person's.
	useLayoutEffect(() => {
		if (fitted.current || layout.nodes.length === 0) return;
		fitted.current = true;
		fit();
	}, [fit, layout.nodes.length]);

	// The wheel pans; with ⌘ or ctrl (a trackpad's pinch comes so) it zooms about the pointer. Not passive: the page
	// must not scroll or zoom under it.
	useEffect(() => {
		const element = canvas.current;
		if (element === null) return;
		const at = (event: { clientX: number; clientY: number }) => {
			const box = element.getBoundingClientRect();
			return { x: event.clientX - box.left, y: event.clientY - box.top };
		};
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			auto.current = false;
			if (event.ctrlKey || event.metaKey) {
				const { x, y } = at(event);
				// A pinch comes in small deltas, a wheel's notch as 100 or more: one event is a quarter's zoom at most.
				const delta = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, event.deltaY));
				setView((current) => zoomAt(current, Math.exp(-delta * 0.01), x, y));
			} else setView((current) => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
		};
		let pinch = 1;
		const onGestureStart = (event: Event) => {
			event.preventDefault();
			pinch = 1;
		};
		const onGestureChange = (event: Event) => {
			event.preventDefault();
			const gesture = event as GestureEvent;
			auto.current = false;
			const factor = gesture.scale / pinch;
			pinch = gesture.scale;
			const { x, y } = at(gesture);
			setView((current) => zoomAt(current, factor, x, y));
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		element.addEventListener("gesturestart", onGestureStart);
		element.addEventListener("gesturechange", onGestureChange);
		return () => {
			element.removeEventListener("wheel", onWheel);
			element.removeEventListener("gesturestart", onGestureStart);
			element.removeEventListener("gesturechange", onGestureChange);
		};
	}, []);

	const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		drag.current = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y };
		moved.current = false;
		event.currentTarget.setPointerCapture(event.pointerId);
	};
	const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		const from = drag.current;
		if (from === null) return;
		if (Math.abs(event.clientX - from.x) + Math.abs(event.clientY - from.y) > 3) {
			moved.current = true;
			auto.current = false;
		}
		setView((current) => ({
			...current,
			x: from.viewX + event.clientX - from.x,
			y: from.viewY + event.clientY - from.y,
		}));
	};
	const onPointerUp = () => {
		drag.current = null;
	};

	const toggle = useCallback((item: LaidOutNode) => {
		setOverrides((current) => new Map(current).set(item.node.id, !item.collapsed));
	}, []);

	// Over the whole tree, not what is laid out: a collapsed node's descendants are in no layout.
	const expandAll = (expand: boolean) => {
		const index = childrenIndex(nodes);
		const next = new Map<string, boolean>();
		for (const node of nodes) {
			if ((index.get(node.id)?.length ?? 0) === 0) continue;
			next.set(node.id, !expand);
			if (expand) next.set(node.id + UNFOLD_SUFFIX, true);
		}
		setOverrides(next);
	};

	const select = useCallback((item: LaidOutNode) => {
		const { node } = item;
		if (node.id.endsWith(FOLD_SUFFIX) && node.parentId !== null) {
			const unfold = node.parentId + UNFOLD_SUFFIX;
			setOverrides((current) => new Map(current).set(unfold, true));
		} else setSelectedId(node.id);
	}, []);

	// What a node opens takes the eye: its details close.
	const act = useCallback((action: NodeAction | undefined) => {
		if (action === undefined) return;
		setSelectedId(null);
		action.run();
	}, []);
	const open = useCallback((item: LaidOutNode) => act(actionsOf(item.node)[0]), [act, actionsOf]);

	// The running work to jump to: the agents at work, else the calls running.
	const running = layout.nodes.filter((item) =>
		agents.size > 0 ? agents.has(item.node.id) : item.node.status === "running" && item.childCount === 0,
	);
	const hiddenRunning =
		agents.size > 0
			? agents.size - running.length
			: layout.nodes.reduce((sum, item) => sum + (item.collapsed ? (item.hidden.running ?? 0) : 0), 0);
	const runningCount = agents.size > 0 ? agents.size : running.length || hiddenRunning;
	const runningLabel =
		agents.size > 0
			? `${runningCount} ${runningCount === 1 ? "agent" : "agents"}`
			: `${runningCount} ${runningCount === 1 ? "call" : "calls"}`;

	const jump = () => {
		const size = frame();
		if (size === null) return;
		if (running.length === 0 || (agents.size > 0 && hiddenRunning > 0)) {
			// Running work is folded away: unfold, and the next press jumps.
			if (hiddenRunning > 0) expandAll(true);
			return;
		}
		const target = [...running].reverse()[jumps.current % running.length];
		if (target === undefined) return;
		jumps.current += 1;
		auto.current = false;
		setView((current) => centerOn(current, size, target));
		setSelectedId(target.node.id);
	};

	const zoom = (factor: number) => {
		const size = frame();
		if (size === null) return;
		auto.current = false;
		setView((current) => zoomAt(current, factor, size.width / 2, size.height / 2));
	};

	// Pi's commands: its dispatch decides whether a key is theirs (a field in focus, a two-step key come first).
	useCommand(ZoomInCommand, () => zoom(1.25));
	useCommand(ZoomOutCommand, () => zoom(0.8));
	useCommand(FitCommand, fit);
	useCommand(JumpCommand, jump);

	// Escape alone is the view's own: it closes the details where the focus is in the view, and is then used up.
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "Escape" || selectedId === null) return;
		setSelectedId(null);
		event.stopPropagation();
	};

	const nothing = all === null || layout.nodes.length === 0;
	const shownStatuses = STATUS_ORDER.filter((status) => (counts[status] ?? 0) > 0);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the details wherever the view's focus is, also on a toolbar button just pressed.
		<div className={styles.root} data-graph="" onKeyDown={onKeyDown} ref={root}>
			<div className={styles.stage}>
				<div
					className={styles.bar}
					data-graph-bar="top"
					ref={(element) => {
						bars.current.top = element;
					}}
				>
					{toolbar}
					<div className={styles.group}>
						<Button
							aria-pressed={activeOnly}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setActiveOnly((value) => !value)}
						>
							Active only
						</Button>
						<Button density="compact" hierarchy="tertiary" onClick={() => expandAll(true)}>
							Expand
						</Button>
						<Button density="compact" hierarchy="tertiary" onClick={() => expandAll(false)}>
							Collapse
						</Button>
					</div>
				</div>
				<div
					className={styles.bar}
					data-graph-bar="foot"
					ref={(element) => {
						bars.current.foot = element;
					}}
				>
					<details
						className={styles.legend}
						key={compact || narrow ? "closed" : "open"}
						open={!compact && !narrow}
					>
						<summary>
							<span>Legend</span>
							{STATUS_ORDER.filter((status) => isActive(status) && (counts[status] ?? 0) > 0).map((status) => (
								<span className={styles.count} key={status}>
									<Dot status={status} />
									{counts[status]}
								</span>
							))}
						</summary>
						<div className={styles.legendBody}>
							{shownStatuses.map((status) => (
								<span className={styles.count} key={status}>
									<Dot status={status} />
									{STATUS_LABEL[status]} <b>{counts[status]}</b>
								</span>
							))}
							{note === undefined ? null : <span className={styles.count}>{note}</span>}
							<span className={styles.hint}>
								Click for details · double-click to open · drag or scroll to pan · ⌘/ctrl + scroll to zoom · J:
								running work
							</span>
						</div>
					</details>
					<div className={styles.corner}>
						{runningCount > 0 ? (
							<div className={styles.group}>
								<Button
									aria-label={`Jump to running work (${runningLabel}), shortcut J`}
									data-graph-jump=""
									density="compact"
									hierarchy="tertiary"
									iconStart={<Dot status="running" />}
									onClick={jump}
								>
									Running {runningLabel}
								</Button>
							</div>
						) : null}
						<div className={styles.group}>
							<Button
								aria-label="Zoom out, shortcut minus"
								density="compact"
								hierarchy="tertiary"
								onClick={() => zoom(0.8)}
							>
								−
							</Button>
							<span className={styles.scale} data-graph-scale="">
								{Math.round(view.scale * 100)}%
							</span>
							<Button
								aria-label="Zoom in, shortcut plus"
								density="compact"
								hierarchy="tertiary"
								onClick={() => zoom(1.25)}
							>
								+
							</Button>
							<Button aria-label="Fit to view, shortcut 0" density="compact" hierarchy="tertiary" onClick={fit}>
								Fit
							</Button>
						</div>
					</div>
				</div>
				{/* biome-ignore lint/a11y/useKeyWithClickEvents: a click on the empty canvas closes the details, as Escape does from the keys. */}
				<div
					aria-label="Agent graph. Drag or scroll to pan; its cards are buttons. Escape closes the details."
					className={styles.canvas}
					onClick={(event) => {
						if (event.target === event.currentTarget && !moved.current) setSelectedId(null);
					}}
					onPointerCancel={onPointerUp}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={onPointerUp}
					// A card focused by Tab beyond the edge makes the browser scroll the canvas: the view pans, it never scrolls.
					onScroll={(event) => event.currentTarget.scrollTo(0, 0)}
					ref={canvas}
					role="application"
					style={{
						backgroundSize: `${20 * view.scale}px ${20 * view.scale}px`,
						backgroundPosition: `${view.x}px ${view.y}px`,
					}}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: focused for its keys (zoom, fit, jump).
					tabIndex={0}
				>
					<div
						className={styles.world}
						style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
					>
						<Edges layout={layout} />
						{layout.nodes.map((item) => (
							<Card
								item={item}
								key={item.node.id}
								onOpen={open}
								onSelect={select}
								onToggle={toggle}
								opens={actionsOf(item.node).length > 0}
								selected={item.node.id === selectedId}
							/>
						))}
					</div>
					{nothing ? (
						<div className={styles.notice} data-graph-notice={error === null ? "empty" : "error"}>
							<div role={error === null ? "status" : "alert"}>
								{error ??
									(all === null
										? "Loading the agent graph…"
										: activeOnly
											? "Nothing is running right now."
											: empty)}
								{error === null && all !== null && activeOnly ? (
									<Button hierarchy="secondary" onClick={() => setActiveOnly(false)}>
										Show everything
									</Button>
								) : null}
							</div>
						</div>
					) : null}
				</div>
			</div>
			{selected === null ? null : (
				<Details
					actions={actionsOf(selected.node)}
					childCount={selected.childCount}
					node={selected.node}
					onAct={act}
					onClose={() => setSelectedId(null)}
					over={slim ? "foot" : compact || narrow ? "end" : undefined}
				/>
			)}
		</div>
	);
}
