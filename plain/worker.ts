// The agents' one tool, `local__plain__tools__check`: whether a design opens in Plain, or what is wrong and where. Agents
// read and write designs with the file tools they have; what a design may hold is `docs/format.md`, which the
// namespace's instructions name.

import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	agentTool,
	bool,
	contribute,
	defineFacet,
	invalid,
	obj,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	answered,
	defineTool,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { DESIGN_BYTES_MAX, PLAIN_SWITCHES, PlainToolsKind } from "./own.ts";
import { plainPlugin } from "./plugin.ts";
import { readerOf } from "./reader.ts";

/** The namespace's one line in every request. */
const DESCRIPTION =
	"Plain: designs people edit on a canvas beside the chat, HTML files in `designs/` of the chat's folder.";

/** What an agent needs to write one, on demand (`api("local__plain__tools")`); under code mode's 400 characters. */
const INSTRUCTIONS =
	"Write designs with your file tools. First read the rules, " +
	'`pi__docs__tools__read({ doc: "local.plain:format" })`: most ordinary HTML is refused. Read a design right before ' +
	"you change it, people edit it too. Check it after every write and fix what it says. People open it in the Plain " +
	"panel beside the chat: tell them its name.";

/** What the check answers. */
const Checked = obj({ opens: bool(), why: opt(str()) });

/** The answer for a design that doesn't open because of `why`, or does. */
const checked = (why: string | undefined): Static<typeof Checked> =>
	why === undefined ? { opens: true } : { opens: false, why };

export default defineFacet((host, self) => {
	switchesTools(self, PlainToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: PLAIN_SWITCHES,
		seed: "Plain",
	});
	contribute(host, plainPlugin.id("agent"), (own) => {
		const harness = own.registry(SessionHarness);
		/** Plain's reader, made at the first check. */
		let reader: Promise<ReturnType<typeof readerOf>> | undefined;
		const read = () => {
			reader ??= readFile(pluginFile("vendor/main.js"), "utf8").then(readerOf);
			return reader;
		};
		switchedTools(own, PlainToolsKind, [
			defineTool({
				name: agentTool(PlainToolsKind.name, "check"),
				description:
					"Says whether a design opens in Plain (`opens`), or `why` not, with the line and column. `file` is its path, " +
					"full or from the chat's folder.",
				parameters: obj({ file: str({ min: 1, max: 4096 }) }),
				structuredOutputSchema: Checked,
				replay: "safe",
				execute: async ({ file }, api, context) => {
					const at = await harness.value?.location(conversationKey(api.conversationId), context);
					const env = at === undefined ? undefined : await harness.value?.env(at, context);
					if (at === undefined || env === undefined) throw invalid("args", "plain: this chat works in no folder");
					const info = await env.fileInfo(file, context);
					if (info.ok && info.value.size > DESIGN_BYTES_MAX)
						return answered(checked("A design can’t be larger than 8 MB."));
					const html = await env.readTextFile(file, context);
					if (html.ok) return answered(checked((await read())(html.value)));
					return answered(
						checked(html.error.code === "not_found" ? "There is no such file." : html.error.message),
					);
				},
			}),
		]);
	});
});
