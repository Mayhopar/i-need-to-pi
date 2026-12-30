// A browser's keeping, against an IndexedDB that behaves as browsers' do: what one can't store comes back as nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vaultOf } from "../vault.ts";

const kept = new Map<string, unknown>();
/** What the database gives for a stored value: the page opens it once. */
let back: (value: unknown) => unknown = (value) => value;

/** A database in memory, which gives `gives(value)` for a stored value. */
function databaseGiving(gives: typeof back) {
	kept.clear();
	back = gives;
	const answers = (result: unknown) => {
		const request = { result, onsuccess: () => {}, onerror: () => {} };
		queueMicrotask(() => request.onsuccess());
		return request;
	};
	const store = {
		get: (key: string) => answers(kept.has(key) ? back(kept.get(key)) : undefined),
		put: (value: unknown, key: string) => answers(void kept.set(key, value)),
	};
	const base = { transaction: () => ({ objectStore: () => store }) };
	Object.assign(globalThis, { indexedDB: { open: () => answers(base) } });
	return kept;
}

describe("a browser's keeping", () => {
	it("has no device where the browser gives nothing back for its keys", async () => {
		// WebKit, for a kind of key it can't store: no error, and `null`.
		databaseGiving(() => null);
		assert.equal(await vaultOf("ann").keys(), undefined);
	});

	it("gives the same pair again", async () => {
		const kept = databaseGiving((value) => value);
		const pair = await vaultOf("bo").keys();
		assert.ok(pair);
		assert.deepEqual([...kept.values()], [pair]);
	});
});
