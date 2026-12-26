import { contribute, defineFacet, isLoopback, Translations, until } from "@earendil-works/pi-roam/v1";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import { AddThing, Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import { LocationPage, LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComponentType } from "react";
import { FolderAsks, withWindowPage, withWindowPress } from "./choose-folder.tsx";
import { messages } from "./messages.ts";
import { withFolderWindow } from "./open-project.tsx";
import { openProjectPlugin } from "./plugin.ts";

/** Whether this page is shown by the Mac Pi runs on: the one screen the folder window can be seen on. */
const onThisMac = () => isLoopback(new URL(location.href)) && navigator.userAgent.includes("Macintosh");

/** Coding's own English texts, with its entries for a new project named for what they do here. */
const renamed = coding.translations
	.filter(({ locale }) => locale === "en")
	.map(({ namespace, locale, messages: texts }) => ({
		namespace,
		locale,
		messages: { ...texts, newProject: "Open project…" },
		override: true as const,
	}));

export default defineFacet((host, self) => {
	const here = onThisMac();
	self.contribute(Translations, here ? [...messages.translations, ...renamed] : messages.translations);
	if (!here) return;
	pageHold(self, FolderAsks);
	contribute(host, openProjectPlugin.id("parts"), (self) => {
		const replacing = self.writable<readonly ComponentEntry[]>([]);
		self.contribute(Components, replacing);
		const components = self.registry(Components);
		self.onLive(async (ctx) => {
			// The parts Pi would draw, taken before this plugin's take their places: they still draw the rest.
			const parts = [AddThing, LocationPage, LocationPicker];
			const all = await until(components, (value) => parts.every(({ name }) => value.has(name)), ctx);
			const builtIn = <Props,>(token: ComponentToken<Props>) =>
				all.get(token.name)?.value.component as unknown as ComponentType<Props>;
			const page = builtIn(LocationPage);
			replacing.set([
				componentOf(AddThing, withFolderWindow(builtIn(AddThing)), { replaces: true }),
				componentOf(LocationPage, withWindowPage(page), { replaces: true }),
				componentOf(LocationPicker, withWindowPress(builtIn(LocationPicker), page), { replaces: true }),
			]);
		});
	});
});
