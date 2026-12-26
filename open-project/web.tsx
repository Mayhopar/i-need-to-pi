import { contribute, defineFacet, isLoopback, Translations, until } from "@earendil-works/pi-roam/v1";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import { AddThing, Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentProps, ComponentType } from "react";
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
	contribute(host, openProjectPlugin.id("add-thing"), (self) => {
		const replacing = self.writable<readonly ComponentEntry[]>([]);
		self.contribute(Components, replacing);
		const components = self.registry(Components);
		self.onLive(async (ctx) => {
			// The add sheet Pi would draw, taken before this plugin's takes its place: it still draws the rest.
			const all = await until(components, (value) => value.has(AddThing.name), ctx);
			const BuiltIn = all.get(AddThing.name)?.value.component as ComponentType<ComponentProps<typeof AddThing>>;
			replacing.set([componentOf(AddThing, withFolderWindow(BuiltIn), { replaces: true })]);
		});
	});
});
