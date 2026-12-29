// Asks GitHub once a day which version of the bundle is the newest, and tells the owners while it is newer than the one
// that runs. Its answer and the version hidden last are kept across starts.

import {
	type Context,
	defineFacet,
	EpochMs,
	epochNow,
	method,
	NO_TIME,
	nul,
	obj,
	sleep,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Release, Updates } from "./own.ts";
import manifest from "./plugin.json" with { type: "json" };
import { versionPlugin } from "./plugin.ts";
import { newer, releaseOf } from "./release.ts";

/** The bundle's changelog as it is on GitHub now. */
const CHANGELOG = "https://raw.githubusercontent.com/forktheseguys/i-need-to-pi/main/version/CHANGELOG.md";
const TIMEOUT_MS = 10_000;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

const Kept = versionPlugin.document("news", {
	version: 1,
	schema: obj({ checkedAt: EpochMs, newest: union([nul(), Release]), hidden: str() }),
	initial: () => ({ checkedAt: NO_TIME, newest: null, hidden: "" }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** The Pi's one check, for as long as its server runs. */
const News = versionPlugin.local("news", {
	version: 1,
	params: {},
	members: { offer: union([nul(), Release]), hide: method(obj({ version: str() })) },
});

export default defineFacet((host) => {
	host.serve(News, (_params, self) => {
		const kept = self.document(Kept);
		self.onLive(async (ctx) => {
			for (;;) {
				const wait = kept.value.checkedAt + DAY - epochNow();
				// Never longer than a day, also where the clock was set back since.
				if (wait > 0) await sleep(Math.min(wait, DAY), ctx);
				const text = await changelog(ctx);
				if (text === undefined) {
					await sleep(HOUR, ctx);
					continue;
				}
				await kept.change((draft) => {
					draft.checkedAt = epochNow();
					draft.newest = releaseOf(text, manifest.version);
				}, ctx);
			}
		});
		return {
			offer: self.derive([kept], ([{ newest, hidden }]) =>
				newest !== null && newest.version !== hidden && newer(newest.version, manifest.version) ? newest : null,
			),
			hide: async ({ version }, ctx) => {
				await kept.change((draft) => {
					draft.hidden = version;
				}, ctx);
				return null;
			},
		};
	});
	host.serve(
		Updates,
		(_params, _principal, _admitted, self) => {
			const news = self.get(News, {});
			return {
				offer: self.derive([news.offer], ([offer]) => offer),
				hide: (args, ctx) => news.hide(args, ctx),
			};
		},
		{ admit: admitOwner },
	);
});

/** The changelog's text; `undefined` where GitHub can't be reached, which is no news and no trouble to report. */
async function changelog(ctx: Context): Promise<string | undefined> {
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	try {
		const answer = await fetch(CHANGELOG, {
			signal: ctx.abortSignal === undefined ? timeout : AbortSignal.any([ctx.abortSignal, timeout]),
		});
		return answer.ok ? await answer.text() : undefined;
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return undefined;
	}
}
