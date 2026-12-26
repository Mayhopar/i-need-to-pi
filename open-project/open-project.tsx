// The add sheet asked for a new project, answered by the Mac's folder window: no form, just the project picked. Any
// other add sheet, and a new project where no window opens, is the one Pi draws.

import { type WorkspaceId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import {
	type AddThing,
	ErrorLine,
	SheetFrame,
	useAction,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, type ComponentType, useEffect, useEffectEvent, useState } from "react";
import { messages } from "./messages.ts";
import { FolderWindow } from "./own.ts";

/** Coding's project kind by name: its contract would come along with the import. */
const PROJECT = "pi.coding.project";

type AddThingProps = ComponentProps<typeof AddThing>;

/** Where an open stands: the window up (nothing on the page), no window (Pi's form), or refused, with why. */
type Standing =
	| { readonly kind: "window" }
	| { readonly kind: "form" }
	| { readonly kind: "refused"; readonly why: string };

/** The add sheet `BuiltIn`, but for a new project, which opens the folder window. */
export function withFolderWindow(BuiltIn: ComponentType<AddThingProps>): ComponentType<AddThingProps> {
	return function AddThingOrFolder(props) {
		return props.start?.kind === PROJECT ? <OpenProject {...props} BuiltIn={BuiltIn} /> : <BuiltIn {...props} />;
	};
}

function OpenProject({ BuiltIn, ...props }: AddThingProps & { readonly BuiltIn: ComponentType<AddThingProps> }) {
	const { workspace, opens, onAdded, onClose } = props;
	const held = useHeld(FolderWindow, {}, []);
	const calls = held.kind === "ready" ? held.held.plain : undefined;
	const { overlap } = useAction(calls);
	const links = useLinks();
	const [standing, setStanding] = useState<Standing>({ kind: "window" });
	const opened = useEffectEvent((project: WorkspaceId) => {
		if (opens === true) links.open({ kind: "workspace", workspace: project });
		onAdded({ kind: "workspace", workspace: project });
	});
	const cancelled = useEffectEvent(onClose);
	useEffect(() => {
		if (calls === undefined) return;
		// Gone from the page, the window goes too.
		const gone = new AbortController();
		void overlap((ctx) => calls.open({ workspace }, withAbortSignal(gone.signal, ctx))).then((answer) => {
			if (gone.signal.aborted) return;
			if (answer.kind === "failed") return setStanding({ kind: "refused", why: answer.error });
			if (answer.value.kind === "project") opened(answer.value.workspace);
			else if (answer.value.kind === "cancelled") cancelled();
			else setStanding({ kind: "form" });
		});
		return () => gone.abort();
	}, [calls, workspace, overlap]);
	if (standing.kind === "refused") return <Refused onClose={onClose} why={standing.why} />;
	// No owner's page, or no window here: Pi's form.
	if (standing.kind === "form" || held.kind === "unavailable" || held.kind === "failed") return <BuiltIn {...props} />;
	return null;
}

/** Why the folder picked got no project. */
function Refused({ why, onClose }: { readonly why: string; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	return open ? (
		<SheetFrame onClose={sheet.close} title={t("title")}>
			<ErrorLine text={why} />
		</SheetFrame>
	) : null;
}
