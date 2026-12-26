// The add sheet asked for a new project, answered by the Mac's folder window: no form, just the project picked. Any
// other add sheet, and a new project where no window opens, is the one Pi draws.

import { type AddThing, useLinks } from "@earendil-works/pi-roam/v1/web";
import { type ComponentProps, type ComponentType, useState } from "react";
import { Refused } from "./refused.tsx";
import { useFolderWindow } from "./use-folder-window.ts";

/** Coding's project kind by name: its contract would come along with the import. */
const PROJECT = "pi.coding.project";

type AddThingProps = ComponentProps<typeof AddThing>;

/** The add sheet `BuiltIn`, but for a new project, which opens the folder window. */
export function withFolderWindow(BuiltIn: ComponentType<AddThingProps>): ComponentType<AddThingProps> {
	return function AddThingOrFolder(props) {
		return props.start?.kind === PROJECT ? <OpenProject {...props} BuiltIn={BuiltIn} /> : <BuiltIn {...props} />;
	};
}

function OpenProject({ BuiltIn, ...props }: AddThingProps & { readonly BuiltIn: ComponentType<AddThingProps> }) {
	const { workspace, opens, onAdded, onClose } = props;
	const links = useLinks();
	const [form, setForm] = useState(false);
	const why = useFolderWindow(
		(window, ctx) => window.open({ workspace }, ctx),
		(answer) => {
			if (answer.kind === "noWindow") return setForm(true);
			if (answer.kind === "cancelled") return onClose();
			if (opens === true) links.open(answer);
			onAdded(answer);
		},
	);
	if (form) return <BuiltIn {...props} />;
	return why === undefined ? null : <Refused onClose={onClose} title="openProject" why={why} />;
}
