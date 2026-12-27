// The designs of the chat's folder, the last changed first, and New: a name, then the empty design opens. The list follows
// the folder, so a design an agent writes appears by itself.

import { Button, EmptyState, Form, Input } from "@earendil-works/elanor-react";
import { AddIcon, ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { PlainIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { nameOf } from "./names.ts";
import { Designs } from "./own.ts";
import styles from "./plain.module.css";
import { Refused, Said, type Where } from "./said.tsx";
import { whenOf } from "./when.ts";

const READ = ["found"] as const;

export function DesignList({ where, onOpen }: { readonly where: Where; readonly onOpen: (file: string) => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Designs, where, READ);
	const [naming, setNaming] = useState(false);
	const now = useNow();
	if (hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <Refused hold={hold} />;
	const { found } = hold.held.data;
	if (found.kind === "linked") return <Said hint={t("linked")} title={t("noAccess")} />;
	const { designs } = found;
	const create = (
		<Button
			data-plain-new=""
			hierarchy="secondary"
			semantic="neutral"
			iconStart={<AddIcon />}
			onClick={() => setNaming(true)}
		>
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
				<EmptyState.Root className={styles.said} data-plain-empty="">
					<EmptyState.Illustration className={styles.icon}>
						<PlainIcon />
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
					{designs.map(({ file, modified }) => (
						<li key={file}>
							<button className={styles.row} data-plain-design={file} onClick={() => onOpen(file)} type="button">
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
					data-plain-name=""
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

/** The time, a minute at a time. */
function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return Math.max(now, Date.now());
}
