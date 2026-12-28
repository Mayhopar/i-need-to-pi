// The designs of the chat's folder, the last changed first, and New: a name, then the empty design opens. The list follows
// the folder, so a design an agent writes appears by itself.

import { Button, EmptyState, Form, Input } from "@earendil-works/elanor-react";
import { AddIcon, ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useState } from "react";
import { PigFace } from "./icons.tsx";
import { messages } from "./messages.ts";
import { nameOf } from "./names.ts";
import { Designs, type Found, type Listed } from "./own.ts";
import styles from "./pig.module.css";
import { Refused, Said, type Where } from "./said.tsx";
import { whenOf } from "./when.ts";

const READ = ["found"] as const;

export function DesignList({ where, onOpen }: { readonly where: Where; readonly onOpen: (file: string) => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Designs, where, READ);
	const [naming, setNaming] = useState(false);
	const now = useNow();
	const [fresh, seenFresh] = useFresh(hold.kind === "ready" ? hold.held.data.found : undefined);
	if (hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <Refused hold={hold} />;
	const { found } = hold.held.data;
	if (found.kind === "linked") return <Said hint={t("linked")} title={t("noAccess")} />;
	const { designs } = found;
	const create = (
		<Button data-pig-new="" iconStart={<AddIcon />} onClick={() => setNaming(true)}>
			{t("newDesign")}
		</Button>
	);
	return (
		<div className={styles.list}>
			{naming ? (
				<NewDesign designs={hold.held.plain} onCancel={() => setNaming(false)} onMade={onOpen} />
			) : designs.length === 0 ? null : (
				<div className={styles.head}>
					<h2>{t("list")}</h2>
					{create}
				</div>
			)}
			{designs.length === 0 && !naming ? (
				<EmptyState.Root className={styles.said} data-pig-empty="">
					<EmptyState.Illustration>
						<PigFace />
					</EmptyState.Illustration>
					<EmptyState.Body>
						<EmptyState.Copy>
							<EmptyState.Title level={3}>{t("empty")}</EmptyState.Title>
							<EmptyState.Description>{t("emptyHint")}</EmptyState.Description>
						</EmptyState.Copy>
						<EmptyState.Actions className={styles.actions}>{create}</EmptyState.Actions>
					</EmptyState.Body>
				</EmptyState.Root>
			) : (
				<ul className={styles.rows}>
					{designs.map(({ file, modified }, place) => (
						// One after the other, the first dozen: a long list doesn't keep anyone waiting.
						<li key={file} style={{ "--place": Math.min(place, 12) } as CSSProperties}>
							<button
								className={styles.row}
								data-pig-design={file}
								data-pig-fresh={fresh.has(file) ? "" : undefined}
								onAnimationEnd={seenFresh}
								onClick={() => onOpen(file)}
								type="button"
							>
								<span className={styles.name}>{nameOf(file)}</span>
								<span className={styles.when}>{whenOf(modified, now)}</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** The name of a new design; made, it opens. */
function NewDesign({
	designs,
	onMade,
	onCancel,
}: {
	readonly designs: {
		make(
			args: { readonly name: string },
			ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
		): Promise<{ readonly file: string }>;
	};
	readonly onMade: (file: string) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const [name, setName] = useState("");
	const action = useAction();
	const make = async () => {
		const made = await action.run((ctx) => designs.make({ name }, ctx));
		if (made.kind === "done") onMade(made.value.file);
	};
	return (
		<Form className={styles.new} onFormSubmit={() => void make()}>
			<div className={styles.fields}>
				<Input
					aria-label={t("name")}
					autoFocus
					data-pig-name=""
					onValueChange={setName}
					onKeyDown={(event) => {
						if (event.key === "Escape") onCancel();
					}}
					placeholder={t("name")}
					value={name}
				/>
				<Button disabled={name.trim() === ""} pending={action.pending} type="submit">
					{t("create")}
				</Button>
				<Button hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Form>
	);
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The designs that came since the list was first seen, at its last change: the ones an agent just made; and what forgets them,
 * once they lit up: a tab shown again would light them up again.
 */
function useFresh(found: Found | undefined): readonly [fresh: ReadonlySet<string>, forget: () => void] {
	const [seen, setSeen] = useState<{ readonly found: Found | undefined; readonly fresh: ReadonlySet<string> }>({
		found,
		fresh: NONE,
	});
	if (found !== seen.found) {
		const before = seen.found?.kind === "designs" ? new Set(filesOf(seen.found.designs)) : undefined;
		const came = found?.kind === "designs" ? filesOf(found.designs) : [];
		setSeen({ found, fresh: before === undefined ? NONE : new Set(came.filter((file) => !before.has(file))) });
	}
	return [seen.fresh, () => setSeen((now) => ({ ...now, fresh: NONE }))];
}

const filesOf = (designs: readonly Listed[]) => designs.map(({ file }) => file);

/** The time, a minute at a time. */
function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return Math.max(now, Date.now());
}
