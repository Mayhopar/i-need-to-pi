// The bundle's version above the sidebar's foot, a link to its thread on Discord beside it, and for the Pi's owners a card
// above both while a newer version is out. A section of the rail draws them, so they come and go with it; nothing on a
// phone, and nothing in the collapsed sidebar (version.module.css).

import { Button, ButtonLink, IconButton, Link } from "@earendil-works/elanor-react";
import {
	ControlPlugins,
	outcomeUnsettled,
	type SourceRow,
	type SourcesChanged,
} from "@earendil-works/pi-roam/v1/control";
import {
	CloseIcon,
	ErrorLine,
	type PlainAccess,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages.ts";
import { type Release, Updates } from "./own.ts";
import manifest from "./plugin.json" with { type: "json" };
import styles from "./version.module.css";

const THREAD = "https://discord.com/channels/1456806362351669492/1585415875241054210";
const REPOSITORY = "https://github.com/Mayhopar/i-need-to-pi";
const CHANGES = `${REPOSITORY}/blob/main/version/CHANGELOG.md`;
const ZIP = `${REPOSITORY}/archive/refs/heads/main.zip`;

/** A link out of Pi, in the reader's browser. */
const OUT = { rel: "noopener noreferrer", target: "_blank" } as const;

export function VersionLine() {
	const { t } = useMessages(messages);
	const place = usePlace(!useNarrowViewport());
	if (place === null) return null;
	return createPortal(
		<div className={styles.version} data-version="">
			<NewVersion />
			<div className={styles.line}>
				<span className={styles.running} data-version-running="">
					{t("running", manifest.version)}
				</span>
				<Link data-version-discuss="" href={THREAD} variant="inherit" {...OUT}>
					{t("discuss")}
				</Link>
			</div>
		</div>,
		place,
	);
}

/**
 * A place of ours right before the sidebar's foot, which has no slot, while `on`. The foot is drawn beside the rail, in the
 * same commit, so it is there; an element of its own keeps the keyboard's order the one people see.
 */
function usePlace(on: boolean): HTMLElement | null {
	const [place, setPlace] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		const foot = document.querySelector("[data-coding-sidebar] [data-coding-rail-foot]");
		if (!on || foot === null) return;
		const made = document.createElement("div");
		foot.before(made);
		setPlace(made);
		return () => {
			made.remove();
			setPlace(null);
		};
	}, [on]);
	return place;
}

/** The card, for an owner while a version newer than the running one is out and not hidden. */
function NewVersion() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Only an owner asks: the object admits nobody else.
	const hold = useHeld(Updates, owner ? {} : undefined, ["offer"]);
	if (hold.kind !== "ready") return null;
	const { offer } = hold.held.data;
	return offer === null ? null : <Card offer={offer} updates={hold.held.plain} />;
}

function Card({ offer, updates }: { readonly offer: Release; readonly updates: PlainAccess<typeof Updates> }) {
	const { t } = useMessages(messages);
	const title = useId();
	const hold = useHeld(ControlPlugins, {}, ["sources"]);
	const hiding = useAction(updates);
	const updating = useAction(hold.kind === "ready" ? hold.held.plain : undefined);
	const [trouble, setTrouble] = useState<string>();
	if (hold.kind !== "ready") return null;
	const { plain: plugins, data } = hold.held;
	/** What Pi installed the bundle from; none for a plugin folder of the Pi's own. */
	const source = data.sources.rows.find((row) => row.plugins.some((name) => name === manifest.name));
	// Pi updates what follows a branch or a range; a folder or a pinned copy is its owner's to replace.
	const updatable =
		source !== undefined && !source.pinned && source.running?.kind !== "dir" ? source.source : undefined;
	const busy = updating.pending || source?.state.kind === "working";
	const update = async (from: SourceRow["source"]) => {
		setTrouble(undefined);
		const answer = await updating.run(async (ctx) => {
			// Pi installs what its last check found, up to a day old: a commit before the version the card names.
			await plugins.checkUpdates({}, ctx);
			return plugins.update({ source: from }, ctx);
		});
		if (answer.kind === "done")
			setTrouble(troubleOf(answer.value) ?? (answer.value.sources.length === 0 ? t("nothingNewer") : undefined));
	};
	return (
		<section aria-labelledby={title} className={styles.card} data-version-card={offer.version}>
			<div className={styles.head}>
				<h2 className={styles.title} id={title}>
					{t("newVersion", offer.version)}
				</h2>
				<IconButton
					aria-label={t("hide")}
					data-version-hide=""
					density="compact"
					onClick={() => void hiding.run((ctx) => updates.hide({ version: offer.version }, ctx))}
				>
					<CloseIcon />
				</IconButton>
			</div>
			{offer.notes.length === 0 ? null : (
				<ul className={styles.notes}>
					{offer.notes.map((note) => (
						<li key={note}>
							<span>{note}</span>
						</li>
					))}
				</ul>
			)}
			<div className={styles.acts}>
				{updatable === undefined ? (
					<ButtonLink
						className={styles.act}
						data-version-download=""
						density="compact"
						hierarchy="secondary"
						href={ZIP}
						semantic="neutral"
						{...OUT}
					>
						{t("download")}
					</ButtonLink>
				) : (
					<Button
						className={styles.act}
						data-version-update=""
						density="compact"
						pending={busy}
						hierarchy="secondary"
						onClick={() => void update(updatable)}
						semantic="neutral"
					>
						{busy ? t("updating") : t("update")}
					</Button>
				)}
				<Link data-version-changes="" href={CHANGES} variant="inherit" {...OUT}>
					{t("allChanges")}
				</Link>
			</div>
			<ErrorLine text={updating.error ?? trouble ?? hiding.error} />
		</section>
	);
}

/** Why an update isn't running, in Pi's words: not installed, or installed and not rolled out. */
function troubleOf({ sources, rollout }: SourcesChanged): string | undefined {
	const unsettled = sources.map(({ outcome }) => outcome).find(outcomeUnsettled);
	return unsettled?.why ?? (rollout.kind === "owed" ? rollout.why : undefined);
}
