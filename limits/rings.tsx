// A ring per subscription at the sidebar's foot, between what stands at its start and its end, and the card with every
// limit. A section of the rail draws it, so it comes and goes with the rail; the foot has no slot, so it goes in by a
// portal, after what Pi draws there.

import { Popover } from "@earendil-works/elanor-react";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./limits.module.css";
import { CLAUDE, CODEX, type Mark } from "./marks.ts";
import { type Account, type Limit, Limits } from "./own.ts";
import { ago, left, ringOf, tone, usedNow } from "./words.ts";

const MARKS: Readonly<Record<Account["type"], Mark>> = { anthropic: CLAUDE, "openai-codex": CODEX };

export function Rings() {
	const hold = useHeld(Limits, {}, ["accounts"]);
	const now = useNow();
	const [foot, setFoot] = useState<Element | null>(null);
	// The foot is drawn beside the rail, in the same commit; looked for again in case Pi drew another since.
	useLayoutEffect(() => {
		if (foot?.isConnected !== true) setFoot(document.querySelector("[data-coding-rail-foot]"));
	});
	const accounts = hold.kind === "ready" ? hold.held.data.accounts : [];
	if (foot === null || accounts.length === 0) return null;
	const sorted = [...accounts].sort((a, b) => a.type.localeCompare(b.type) || a.provider.localeCompare(b.provider));
	return createPortal(
		<div className={styles.rings} data-limits="">
			{sorted.map((account) => (
				<Ring account={account} key={account.provider} now={now} />
			))}
		</div>,
		foot,
	);
}

/** The time, a step a minute. */
function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

function Ring({ account, now }: { readonly account: Account; readonly now: number }) {
	const mark = MARKS[account.type];
	const tightest = ringOf(account.limits, now);
	const summary = account.limits.map((limit) => `${limit.label} ${usedNow(limit, now)}%`).join(", ");
	return (
		<Popover.Root>
			<Popover.Trigger
				aria-label={`${mark.name} limits used: ${summary}`}
				className={styles.ring}
				closeDelay={80}
				data-limits-ring={account.type}
				data-tone={tone(tightest)}
				delay={0}
				openOnHover
			>
				<svg aria-hidden="true" className={styles.track} fill="none" viewBox="0 0 28 28">
					<circle cx={14} cy={14} r={12.75} />
					{tightest === 0 ? null : (
						<circle
							cx={14}
							cy={14}
							pathLength={100}
							r={12.75}
							strokeDasharray={`${Math.min(100, tightest)} 100`}
						/>
					)}
				</svg>
				<MarkIcon mark={mark} />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={8}>
					<Popover.Popup className={styles.card} data-limits-card="" initialFocus={false}>
						<div className={styles.head}>
							<MarkIcon mark={mark} />
							<Popover.Title className={styles.name}>{mark.name}</Popover.Title>
							{account.email === null ? null : <span className={styles.email}>{account.email}</span>}
							{account.plan === null ? null : <span className={styles.plan}>{account.plan}</span>}
						</div>
						<div className={styles.rows}>
							{account.limits.map((limit) => (
								<Row key={limit.label} limit={limit} now={now} />
							))}
						</div>
						<div className={styles.age}>{ago(account.at, now)}</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function Row({ limit, now }: { readonly limit: Limit; readonly now: number }) {
	const used = usedNow(limit, now);
	const reset = left(limit.resetsAt, now);
	return (
		<div className={styles.row} data-tone={tone(used)}>
			<span className={styles.label}>{limit.label}</span>
			<span className={styles.meter}>
				<span style={{ inlineSize: `${Math.min(100, used)}%` }} />
			</span>
			<span className={styles.used}>{used}%</span>
			<span className={styles.reset}>{reset === null ? null : `↺ ${reset}`}</span>
		</div>
	);
}

function MarkIcon({ mark }: { readonly mark: Mark }) {
	return (
		<svg aria-hidden="true" className={styles.mark} fill={mark.fill} viewBox={mark.viewBox}>
			<path d={mark.path} />
		</svg>
	);
}
