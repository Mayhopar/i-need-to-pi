// Keeps each account's last limits, takes them from the agents' workers and shows them to the owners.

import {
	allow,
	bool,
	constant,
	defineFacet,
	deny,
	json,
	method,
	num,
	obj,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Account, LimitReports, Limits } from "./own.ts";
import { limitsPlugin } from "./plugin.ts";

/** How old limits get before a worker asks again. */
const DUE_MS = 3 * 60_000;
/** An account not heard of for this long is gone. */
const GONE_MS = 30 * 24 * 60 * 60_000;

const Rows = limitsPlugin.table("accounts", {
	version: 1,
	columns: { provider: str(), at: num(), account: json(Account, { version: 1 }) },
	key: ["provider"],
});

const LimitStore = limitsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		accounts: queries(obj({ account: Account }), { all: obj({}) }),
		due: method(obj({ provider: str() }), bool()),
		put: method(Account),
	},
});

export default defineFacet((host) => {
	host.serve(LimitStore, (_params, self) => {
		const rows = self.table(Rows);
		const asked = new Map<string, number>();
		return {
			accounts: self.queries(
				rows,
				{ reads: ["account"], map: ({ account }) => ({ account }) },
				{ all: (_args: object) => query(Rows) },
			),
			due: async ({ provider }) => {
				const now = Date.now();
				if (now - (asked.get(provider) ?? 0) < DUE_MS) return false;
				asked.set(provider, now);
				return true;
			},
			put: (account, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { provider: account.provider, at: account.at, account });
					return null;
				}, ctx),
		};
	});
	host.serve(
		LimitReports,
		(_params, _principal, _admitted, self) => {
			const store = self.get(LimitStore, {});
			return {
				due: (args, ctx) => store.due(args, ctx),
				report: (account, ctx) => store.put(account, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("limits: a session's worker only"),
				),
		},
	);
	host.serve(
		Limits,
		(_params, _principal, _admitted, self) => {
			const found = self.liveQuery(self.get(LimitStore, {}).accounts.all, {}, { first: 20 });
			return {
				accounts: self.derive([found], ([{ rows }]) =>
					rows.map(({ account }) => account).filter(({ at }) => Date.now() - at < GONE_MS),
				),
			};
		},
		{ admit: admitOwner },
	);
});
