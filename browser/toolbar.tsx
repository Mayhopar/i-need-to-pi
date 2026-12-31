// Above the page: the tabs, when there are two or more, and one row with the way back, the address, the size and the rest.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { Button, IconButton, Input, Tooltip } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChatBubbleIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseSmallIcon,
	CodeIcon,
	ComputerIcon,
	Menu,
	MoreHorizIcon,
	Popover,
	RefreshIcon,
	UploadFileIcon,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./browser.module.css";
import { messages } from "./messages.ts";
import type { BrowserState } from "./protocol.ts";
import { activeTab, addressOf, fullAddress, SIZES, shortAddress, sizeOf } from "./rules.ts";
import type { Act } from "./use-browser.ts";

/** An icon button's name, also for who points at it. */
export function Tip({ label, children }: { readonly label: string; readonly children: ReactElement }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="bottom">
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** One of the row's buttons. `data`: its mark. */
function Tool({
	label,
	data,
	className,
	pressed,
	onClick,
	children,
}: {
	readonly label: string;
	readonly data: Record<`data-${string}`, string>;
	readonly className?: string | undefined;
	readonly pressed?: boolean;
	readonly onClick: () => void;
	readonly children: ReactNode;
}) {
	return (
		<Tip label={label}>
			<IconButton
				aria-label={label}
				aria-pressed={pressed}
				className={className}
				density="compact"
				hierarchy="tertiary"
				onClick={onClick}
				{...data}
			>
				{children}
			</IconButton>
		</Tip>
	);
}

/** How much of the next tab is seen beside the open one: it says that there are more. */
const PEEK = 24;

export function Tabs({ state, act }: { readonly state: BrowserState; readonly act: Act }) {
	const { t } = useMessages(messages);
	const row = useRef<HTMLElement>(null);
	// The open tab stays in view, also in a panel that gets narrower.
	// biome-ignore lint/correctness/useExhaustiveDependencies: again for another open tab, or more or fewer of them.
	useEffect(() => {
		const element = row.current;
		if (element === null) return;
		const observer = new ResizeObserver(() => {
			const open = element.querySelector("[aria-current]")?.parentElement?.getBoundingClientRect();
			if (open === undefined) return;
			const all = element.getBoundingClientRect();
			if (open.left < all.left + PEEK) element.scrollLeft += open.left - all.left - PEEK;
			else if (open.right > all.right - PEEK) element.scrollLeft += open.right - all.right + PEEK;
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [state.active, state.tabs.length]);
	return (
		<nav aria-label={t("tabs")} className={styles.tabs} ref={row}>
			{state.tabs.map((tab) => {
				const title = tab.title || shortAddress(tab.url) || t("newTab");
				return (
					<div className={styles.tab} data-browser-tab={tab.id} key={tab.id}>
						<button
							aria-current={tab.id === state.active ? "page" : undefined}
							className={styles.tabTitle}
							onClick={() => act({ action: "switch", tab: tab.id })}
							title={title}
							type="button"
						>
							{title}
						</button>
						<IconButton
							aria-label={t("closeTab", title)}
							density="compact"
							hierarchy="tertiary"
							onClick={() => act({ action: "close", tab: tab.id })}
							title={t("closeTab", title)}
						>
							<CloseSmallIcon />
						</IconButton>
					</div>
				);
			})}
		</nav>
	);
}

/**
 * The address: Enter opens it, Escape puts the page's back. Reading it takes nothing from Pi. What was typed stays while
 * the field has the focus, and after an address that did not open for as long as the panel says so; once that is gone, or
 * the page went elsewhere, it is out of date.
 */
export function Address({
	url,
	failed,
	open,
}: {
	readonly url: string;
	/** What the person did last failed, and the panel still says so. */
	readonly failed: boolean;
	/** `done`: it opened. */
	readonly open: (url: string, done: () => void) => void;
}) {
	const { t } = useMessages(messages);
	const [focused, setFocused] = useState(false);
	/** What the person typed, and where the page was then. */
	const [draft, setDraft] = useState<{ readonly text: string; readonly url: string }>();
	/** The draft that failure was about. */
	const [told, setTold] = useState<typeof draft>();
	if (failed && told !== draft) setTold(draft);
	const over = draft !== undefined && (draft.url !== url || (!failed && draft === told));
	if (over && !focused) setDraft(undefined);
	const full = fullAddress(url);
	return (
		<Input
			aria-label={t("address")}
			autoCapitalize="off"
			autoComplete="off"
			className={styles.address}
			data-browser-address=""
			inputMode="url"
			onBlur={() => {
				setFocused(false);
				if (draft?.text === full || draft?.text.trim() === "") setDraft(undefined);
			}}
			onFocus={(event) => {
				const field = event.currentTarget;
				setFocused(true);
				// Once the whole address stands there, and the press that gave the focus set its cursor.
				requestAnimationFrame(() => field.select());
			}}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === "Escape") {
					event.stopPropagation();
					setDraft(undefined);
					event.currentTarget.blur();
				}
				const text = draft?.text ?? full;
				if (event.key === "Enter" && text.trim()) {
					event.preventDefault();
					const sent = { text, url };
					event.currentTarget.blur();
					setDraft(sent);
					open(addressOf(text), () => setDraft((now) => (now === sent ? undefined : now)));
				}
			}}
			onValueChange={(text) => setDraft({ text, url })}
			placeholder={t("addressHint")}
			spellCheck={false}
			value={draft?.text ?? (focused ? full : shortAddress(url))}
		/>
	);
}

/** The size the page has: the panel's, a device's or any other. */
function Size({ state, act }: { readonly state: BrowserState; readonly act: Act }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { fitPane, viewport } = state;
	return (
		<Popover.Root popup={popup}>
			<Tip label={t("size")}>
				<Popover.Trigger
					render={
						<IconButton
							aria-label={t("size")}
							aria-pressed={!fitPane}
							className={styles.tool}
							data-browser-size=""
							density="compact"
							hierarchy="tertiary"
						/>
					}
				>
					<ComputerIcon />
				</Popover.Trigger>
			</Tip>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={t("size")} className={styles.sizes} data-browser-sizes="">
						<button
							aria-pressed={fitPane}
							className={styles.choice}
							data-browser-size-of="fit"
							onClick={() => act({ action: "fit" })}
							type="button"
						>
							{t("fits")}
						</button>
						{(["phone", "tablet", "desktop"] as const).map((name) => {
							const { width, height } = SIZES[name];
							return (
								<button
									aria-pressed={!fitPane && viewport.width === width && viewport.height === height}
									className={styles.choice}
									data-browser-size-of={name}
									key={name}
									onClick={() => act({ action: "resize", width, height })}
									type="button"
								>
									{t(name)}
									<span className={styles.quiet}>{`${width} × ${height}`}</span>
								</button>
							);
						})}
						<OwnSize act={act} key={`${viewport.width} ${viewport.height}`} state={state} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function OwnSize({ state, act }: { readonly state: BrowserState; readonly act: Act }) {
	const { t } = useMessages(messages);
	const { viewport } = state;
	const [width, setWidth] = useState(String(viewport.width));
	const [height, setHeight] = useState(String(viewport.height));
	const size = sizeOf(width, height);
	return (
		<form
			className={styles.ownSize}
			onSubmit={(event) => {
				event.preventDefault();
				if (size) act({ action: "resize", ...size });
			}}
		>
			<Input
				aria-label={t("width")}
				data-browser-width=""
				inputMode="numeric"
				onValueChange={setWidth}
				value={width}
			/>
			<span aria-hidden="true">×</span>
			<Input
				aria-label={t("height")}
				data-browser-height=""
				inputMode="numeric"
				onValueChange={setHeight}
				value={height}
			/>
			<Button data-browser-size-use="" disabled={size === undefined} type="submit">
				{t("use")}
			</Button>
			<Button
				data-browser-size-turn=""
				hierarchy="tertiary"
				onClick={() => act({ action: "resize", width: viewport.height, height: viewport.width })}
			>
				{t("turn")}
			</Button>
		</form>
	);
}

export type Drawer = "tools" | "files";

export function Toolbar({
	state,
	act,
	failed,
	commenting,
	onComment,
	onDrawer,
}: {
	readonly state: BrowserState;
	readonly act: Act;
	readonly failed: boolean;
	readonly commenting: boolean;
	readonly onComment: () => void;
	readonly onDrawer: (drawer: Drawer) => void;
}) {
	const { t } = useMessages(messages);
	const add = useRef<HTMLDivElement>(null);
	const popup = usePopup();
	// In a narrow panel the style sheet takes two buttons out of the row. The menu has them exactly then.
	const [moved, setMoved] = useState(false);
	return (
		<div className={styles.bar} data-browser-bar="" ref={add}>
			<Tool data={{ "data-browser-back": "" }} label={t("back")} onClick={() => act({ action: "back" })}>
				<ChevronLeftIcon />
			</Tool>
			<Tool
				className={styles.wide}
				data={{ "data-browser-forward": "" }}
				label={t("forward")}
				onClick={() => act({ action: "forward" })}
			>
				<ChevronRightIcon />
			</Tool>
			<Tool data={{ "data-browser-reload": "" }} label={t("reload")} onClick={() => act({ action: "reload" })}>
				<RefreshIcon />
			</Tool>
			<Address
				failed={failed}
				key={state.active}
				open={(url, done) => act({ action: "navigate", url }, done)}
				url={activeTab(state)?.url ?? "about:blank"}
			/>
			<Tool
				className={styles.wide}
				data={{ "data-browser-new": "" }}
				label={t("newTab")}
				onClick={() => act({ action: "new" })}
			>
				<AddIcon />
			</Tool>
			<Size act={act} state={state} />
			<Tool
				className={styles.tool}
				data={{ "data-browser-comment": "" }}
				label={t("comment")}
				onClick={onComment}
				pressed={commenting}
			>
				<ChatBubbleIcon />
			</Tool>
			<Menu.Root
				popup={{
					...popup,
					onOpenChange: (open, details) => {
						if (open) setMoved(add.current?.querySelector("[data-browser-new]")?.checkVisibility() === false);
						popup.onOpenChange(open, details);
					},
				}}
			>
				<Tip label={t("more")}>
					<Menu.Trigger
						render={
							<IconButton aria-label={t("more")} data-browser-more="" density="compact" hierarchy="tertiary" />
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
				</Tip>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup data-browser-menu="">
							{moved ? (
								<>
									<Menu.Item
										data-browser-menu-item="forward"
										icon={<ChevronRightIcon />}
										onClick={() => act({ action: "forward" })}
									>
										{t("forward")}
									</Menu.Item>
									<Menu.Item
										data-browser-menu-item="new"
										icon={<AddIcon />}
										onClick={() => act({ action: "new" })}
									>
										{t("newTab")}
									</Menu.Item>
								</>
							) : null}
							<Menu.Item data-browser-menu-item="tools" icon={<CodeIcon />} onClick={() => onDrawer("tools")}>
								{t("devTools")}
							</Menu.Item>
							<Menu.Item
								data-browser-menu-item="files"
								icon={<UploadFileIcon />}
								onClick={() => onDrawer("files")}
							>
								{t("files")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</div>
	);
}
