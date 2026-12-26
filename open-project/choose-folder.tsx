// The start screen's folder, picked in the Mac's folder window instead of Pi's list of folders in the command menu:
// Choose a folder… in the list of projects, Change folder beside a project, and the name of a folder picked. The window
// is asked for by a part that lives as long as the page, since the menu a press came from is gone by then.

import { SearchDialog } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import type {
	LocationPage,
	LocationPageProps,
	LocationPicker,
	LocationPickerProps,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComponentProps,
	type ComponentType,
	type ReactNode,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { messages } from "./messages.ts";
import { Refused } from "./refused.tsx";
import { useFolderWindow } from "./use-folder-window.ts";

type PageComponent = ComponentType<ComponentProps<typeof LocationPage>>;
type PickerComponent = ComponentType<ComponentProps<typeof LocationPicker>>;

/** One ask for a folder: what Pi's list would have been given, and that list, for where no window opens. */
type Ask = { readonly where: LocationPageProps; readonly list: ReactNode };

/** Asks for a folder: `FolderAsks`' own, while it is on the page. */
let ask: (next: Ask) => void = () => {};

/** Pi's list of folders as a page of the command menu: the menu closes and the window opens. */
export function withWindowPage(BuiltIn: PageComponent): PageComponent {
	return function WindowPage(where) {
		const { t } = useMessages(messages);
		const close = useRef<HTMLButtonElement>(null);
		const asked = useRef(false);
		const go = useEffectEvent(() => {
			if (asked.current) return;
			asked.current = true;
			ask({ where, list: <BuiltIn {...where} /> });
			close.current?.click();
		});
		useLayoutEffect(() => go(), []);
		return <SearchDialog.Close aria-label={t("chooseFolder")} hidden ref={close} />;
	};
}

/** The name of the folder picked on the start screen: a press opens the window. Every other folder's is Pi's own. */
export function withWindowPress(BuiltIn: PickerComponent, Page: PageComponent): PickerComponent {
	return function WindowPicker(props: LocationPickerProps) {
		if (props.takes !== "choice" || props.look !== "phrase" || props.onChange === undefined)
			return <BuiltIn {...props} />;
		const { workspace, value, onChange, preset } = props;
		const where = { workspace, value, onChange, preset };
		return (
			// Not a control of its own: it only takes the press of Pi's button inside it, a key's press too.
			<span
				onClickCapture={(event) => {
					event.preventDefault();
					event.stopPropagation();
					ask({ where, list: <Page {...where} /> });
				}}
				style={{ display: "contents" }}
			>
				<BuiltIn {...props} />
			</span>
		);
	};
}

/** Takes the asks for the page's life, the newest one alone; draws nothing but a refusal. */
export function FolderAsks() {
	const [asked, setAsked] = useState<{ readonly ask: Ask; readonly count: number }>();
	useEffect(() => {
		ask = (next) => setAsked((last) => ({ ask: next, count: (last?.count ?? 0) + 1 }));
		return () => {
			ask = () => {};
		};
	}, []);
	return asked === undefined ? null : <Asked asked={asked.ask} key={asked.count} onDone={() => setAsked(undefined)} />;
}

/** One ask, from its window to the folder it answers. */
function Asked({ asked, onDone }: { readonly asked: Ask; readonly onDone: () => void }) {
	const { where, list } = asked;
	const { workspace, value, onChange } = where;
	const { t } = useMessages(messages);
	const openMenu = useOpenCommandMenu();
	const at = value === null ? null : value.kind === "folder" ? value.location.machine : value.machine;
	const why = useFolderWindow(
		(window, ctx) => window.pick({ workspace, at }, ctx),
		(answer) => {
			if (answer.kind === "noWindow") openMenu?.({ title: t("chooseFolder"), page: list });
			else if (answer.kind === "folder") onChange(answer);
			onDone();
		},
	);
	return why === undefined ? null : <Refused onClose={onDone} title="chooseFolder" why={why} />;
}
