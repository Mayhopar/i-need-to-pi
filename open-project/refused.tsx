import { ErrorLine, SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
import { messages } from "./messages.ts";

/** Why the folder picked was of no use, in a sheet titled `title`. */
export function Refused({
	title,
	why,
	onClose,
}: {
	readonly title: "openProject" | "chooseFolder";
	readonly why: string;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	return open ? (
		<SheetFrame onClose={sheet.close} title={t(title)}>
			<ErrorLine text={why} />
		</SheetFrame>
	) : null;
}
