// What the plugin's facets share: an account's limits, the object agents' workers report them to, and the one owners
// read them from.

import {
	arr,
	bool,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { limitsPlugin } from "./plugin.ts";

/** One limit: its share used, in percent, and when it starts again. */
export const Limit = obj({ label: str({ max: 100 }), used: int({ min: 0 }), resetsAt: union([num(), nul()]) });
export type Limit = Static<typeof Limit>;

/** An account's limits as its provider gave them at `at`. */
export const Account = obj({
	/** Its model provider's thing id. */
	provider: str({ max: 200 }),
	type: oneOf("anthropic", "openai-codex"),
	email: union([str({ max: 320 }), nul()]),
	plan: union([str({ max: 60 }), nul()]),
	limits: arr(Limit),
	at: num(),
});
export type Account = Static<typeof Account>;

/** Where a session's worker reports limits. */
export const LimitReports = limitsPlugin.remote("reports", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** Whether `provider`'s limits are old enough to ask for again; the caller then does. */
		due: method(obj({ provider: str({ max: 200 }) }), bool()),
		report: method(Account),
	},
});

/** Every account's last limits, for the Pi's owners. */
export const Limits = limitsPlugin.remote("limits", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { accounts: arr(Account) },
});
