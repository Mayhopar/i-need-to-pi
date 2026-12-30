// The drawers below the page: developer tools (what the page logged, asked for and got wrong, and what an element is), and
// files between the page and the project.
// From Pi Roam Browser (MIT, Roland Kákonyi), see THIRD-PARTY-NOTICES.md.

import { Button, IconButton, Input, SegmentedControl } from "@earendil-works/elanor-react";
import { CloseIcon, RefreshIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import styles from "./browser.module.css";
import { messages } from "./messages.ts";
import type { Panel } from "./protocol.ts";
import { Tip } from "./toolbar.tsx";
import type { Act } from "./use-browser.ts";

function Drawer({
	title,
	mark,
	extra,
	onClose,
	children,
}: {
	readonly title: string;
	readonly mark: "data-browser-tools" | "data-browser-files";
	readonly extra?: ReactNode;
	readonly onClose: () => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={title} className={styles.drawer} {...{ [mark]: "" }}>
			<header className={styles.drawerHead}>
				<h2>{title}</h2>
				{extra}
				<Tip label={t("close")}>
					<IconButton
						aria-label={t("close")}
						data-browser-drawer-close=""
						density="compact"
						hierarchy="tertiary"
						onClick={onClose}
					>
						<CloseIcon />
					</IconButton>
				</Tip>
			</header>
			{children}
		</section>
	);
}

export type DevPanel = Panel | "element";
const PANELS = ["console", "network", "errors", "element"] as const satisfies readonly DevPanel[];

export function DevTools({
	tab,
	panel,
	element,
	look,
	onPanel,
	onClose,
}: {
	readonly tab: string;
	readonly panel: DevPanel;
	/** What the last press on the page was on. */
	readonly element: string | undefined;
	readonly look: Act;
	readonly onPanel: (panel: DevPanel) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [read, setRead] = useState<{ readonly of: string; readonly lines: string }>();
	const of = `${tab} ${panel}`;
	/** What is open now: an answer for another tab or list that comes late doesn't take its lines away. */
	const open = useRef(of);
	const refresh = () => {
		if (panel === "element") return;
		look({ action: "diagnostics", panel }, ({ result, tab: from }) => {
			// The server may have another tab in front already, which the panel hears of in a moment.
			if (from !== undefined && from !== tab) return;
			if (open.current === of) setRead({ of, lines: Array.isArray(result) ? result.join("\n") : "" });
		});
	};
	const first = useEffectEvent(refresh);
	// Read again for another tab or list.
	useEffect(() => {
		open.current = of;
		first();
	}, [of]);
	const text = panel === "element" ? element : read?.of === of ? read.lines : undefined;
	return (
		<Drawer
			extra={
				panel === "element" ? null : (
					<Tip label={t("refresh")}>
						<IconButton
							aria-label={t("refresh")}
							data-browser-refresh=""
							density="compact"
							hierarchy="tertiary"
							onClick={refresh}
						>
							<RefreshIcon />
						</IconButton>
					</Tip>
				)
			}
			mark="data-browser-tools"
			onClose={onClose}
			title={t("devTools")}
		>
			<div className={styles.drawerRow}>
				<SegmentedControl.Root<DevPanel>
					aria-label={t("devTools")}
					density="compact"
					onValueChange={([next]) => {
						if (next !== undefined) onPanel(next);
					}}
					value={[panel]}
				>
					{PANELS.map((name) => (
						<SegmentedControl.Item data-browser-panel={name} key={name} value={name}>
							{t(name)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
			{text ? (
				<pre className={styles.output} data-browser-output="">
					{text}
				</pre>
			) : (
				<p className={styles.nothing}>{t(panel === "element" ? "pointAt" : "nothingYet")}</p>
			)}
		</Drawer>
	);
}

type Direction = "upload" | "download";

export function Files({ act, onClose }: { readonly act: Act; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const [direction, setDirection] = useState<Direction>("upload");
	const [selector, setSelector] = useState("");
	const [path, setPath] = useState("");
	const [done, setDone] = useState(false);
	const id = useId();
	const change = (set: (value: string) => void) => (value: string) => {
		set(value);
		setDone(false);
	};
	const up = direction === "upload";
	return (
		<Drawer mark="data-browser-files" onClose={onClose} title={t("files")}>
			<div className={styles.drawerRow}>
				<SegmentedControl.Root<Direction>
					aria-label={t("files")}
					density="compact"
					onValueChange={([next]) => {
						if (next === undefined) return;
						setDirection(next);
						setSelector("");
						setPath("");
						setDone(false);
					}}
					value={[direction]}
				>
					<SegmentedControl.Item data-browser-direction="upload" value="upload">
						{t("upload")}
					</SegmentedControl.Item>
					<SegmentedControl.Item data-browser-direction="download" value="download">
						{t("download")}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
			</div>
			<form
				className={styles.fields}
				onSubmit={(event) => {
					event.preventDefault();
					setDone(false);
					act({ action: direction, selector: selector.trim(), path: path.trim() }, () => setDone(true));
				}}
			>
				<div className={styles.field}>
					<label htmlFor={`${id}-where`}>{t(up ? "uploadWhere" : "downloadWhere")}</label>
					<Input
						id={`${id}-where`}
						autoComplete="off"
						data-browser-selector=""
						onValueChange={change(setSelector)}
						placeholder={t(up ? "uploadWhereHint" : "downloadWhereHint")}
						spellCheck={false}
						value={selector}
					/>
				</div>
				<div className={styles.field}>
					<label htmlFor={`${id}-file`}>{t(up ? "uploadFile" : "downloadFile")}</label>
					<Input
						id={`${id}-file`}
						autoComplete="off"
						data-browser-path=""
						onValueChange={change(setPath)}
						placeholder={t(up ? "uploadFileHint" : "downloadFileHint")}
						spellCheck={false}
						value={path}
					/>
				</div>
				<div className={styles.go}>
					<Button data-browser-transfer="" disabled={!selector.trim() || !path.trim()} type="submit">
						{t(up ? "uploadGo" : "downloadGo")}
					</Button>
					<output className={styles.quiet} data-browser-transferred={done ? "" : undefined}>
						{done ? t("transferred") : null}
					</output>
				</div>
			</form>
		</Drawer>
	);
}
