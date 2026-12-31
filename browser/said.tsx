// What the panel says where there is no page: each state once, calm, with the one thing to do about it.

import { Button, EmptyState, Meter } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./browser.module.css";
import { BrowserIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import type { Installation, Reply } from "./protocol.ts";
import type { Shown } from "./rules.ts";
import { Address } from "./toolbar.tsx";
import type { Act } from "./use-browser.ts";

function Calm({
	title,
	hint,
	children,
}: {
	readonly title: string;
	readonly hint?: ReactNode;
	readonly children?: ReactNode;
}) {
	return (
		<EmptyState.Root className={styles.said}>
			<EmptyState.Illustration className={styles.picture}>
				<BrowserIcon />
			</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={3}>{title}</EmptyState.Title>
					{hint === undefined ? null : <EmptyState.Description>{hint}</EmptyState.Description>}
				</EmptyState.Copy>
				{children === undefined ? null : (
					<EmptyState.Actions className={styles.actions}>{children}</EmptyState.Actions>
				)}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** Pi's first answer is on its way. Said only once it takes a while. */
export function Starting() {
	const { t } = useMessages(messages);
	return <p className={styles.starting}>{t("starting")}</p>;
}

const FAILED = {
	unreachable: "failedUnreachable",
	changed: "failedChanged",
	disk: "failedDisk",
	browser: "failedBrowser",
} as const satisfies Record<Extract<Installation, { kind: "failed" }>["why"], string>;

export function Said({
	shown,
	reply,
	trouble,
	act,
	failed,
	install,
	retry,
}: {
	readonly shown: Exclude<Shown, "page">;
	readonly reply: Reply | undefined;
	readonly trouble: string | undefined;
	readonly act: Act;
	/** What the person did last failed, and the panel still says so. */
	readonly failed: boolean;
	readonly install: () => void;
	readonly retry: () => void;
}) {
	const { t } = useMessages(messages);
	const installation = reply?.installation;
	switch (shown) {
		case "starting":
			return <Starting />;
		case "missing":
			return (
				<Calm hint={t("missingHint")} title={t("missing")}>
					<Button data-browser-install="" hierarchy="primary" onClick={install}>
						{t("install")}
					</Button>
				</Calm>
			);
		case "downloading": {
			const percent = installation?.kind === "downloading" ? (installation.percent ?? 0) : 0;
			return (
				<Calm hint={t("downloadingHint")} title={t("downloading")}>
					<Meter.Root aria-label={t("progress")} className={styles.progress} value={percent}>
						<Meter.Track className={styles.track}>
							<Meter.Indicator className={styles.done} />
						</Meter.Track>
					</Meter.Root>
				</Calm>
			);
		}
		case "failed":
			return (
				<Calm hint={installation?.kind === "failed" ? t(FAILED[installation.why]) : undefined} title={t("failed")}>
					<Button data-browser-again="" onClick={install}>
						{t("again")}
					</Button>
				</Calm>
			);
		case "blank":
			return (
				<Calm hint={t("blankHint")} title={t("blank")}>
					<Address
						failed={failed}
						open={(url, done) =>
							act(reply?.state?.active ? { action: "navigate", url } : { action: "new", url }, done)
						}
						url="about:blank"
					/>
				</Calm>
			);
		case "ended": {
			const ended = reply?.state?.ended;
			return (
				<Calm hint={t("kept")} title={t(ended?.why === "idle" ? "idled" : "crashed")}>
					<Button data-browser-again="" onClick={() => act({ action: "new", url: ended?.url })}>
						{t("openAgain")}
					</Button>
				</Calm>
			);
		}
		case "refused":
			return <Refused why={reply?.refused} />;
		case "trouble":
			return (
				<Calm hint={trouble} title={t("trouble")}>
					<Button data-browser-again="" onClick={retry}>
						{t("again")}
					</Button>
				</Calm>
			);
	}
}

export const refusedHint = (why: Reply["refused"]) =>
	why === "shared" ? "refusedShared" : why === "folder" ? "refusedFolder" : "denied";

export function Refused({ why }: { readonly why: Reply["refused"] }) {
	const { t } = useMessages(messages);
	return <Calm hint={t(refusedHint(why))} title={t("refused")} />;
}
