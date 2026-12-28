import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { draftsOf } from "../drafts.ts";

const A = { base: "a", text: "mine" };

describe("drafts", () => {
	const items = new Map<string, string>();
	let full = false;
	beforeEach(() => {
		items.clear();
		full = false;
		mock.timers.enable({ apis: ["setTimeout"] });
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => items.get(key) ?? null,
				setItem: (key: string, value: string) => {
					if (full) throw new Error("full");
					items.set(key, value);
				},
				removeItem: (key: string) => items.delete(key),
			},
		});
	});
	afterEach(() => mock.timers.reset());
	/** What a page loaded anew has: the browser's storage alone. */
	const reload = () => Reflect.deleteProperty(globalThis, Symbol.for("forktheseguys.pig.drafts"));

	it("outlive the panel, and go once the change is saved", () => {
		draftsOf("one").set(A);
		const next = draftsOf("one");
		assert.deepEqual(next.get(), A);
		assert.equal(draftsOf("two").get(), undefined);
		next.get();
		next.set(undefined);
		assert.equal(draftsOf("one").get(), undefined);
	});

	it("outlive the page where the save takes long, and not otherwise", () => {
		const drafts = draftsOf("three");
		drafts.set(A);
		drafts.set(undefined);
		mock.timers.tick(5000);
		assert.equal(items.size, 0);
		drafts.set(A);
		mock.timers.tick(5000);
		reload();
		const next = draftsOf("three");
		assert.deepEqual(next.get(), A);
		next.set(undefined);
		assert.equal(items.size, 0);
	});

	it("stay on the page where the storage is full, and survive nonsense in it", () => {
		full = true;
		draftsOf("four").set(A);
		mock.timers.tick(5000);
		assert.deepEqual(draftsOf("four").get(), A);
		items.set("forktheseguys.pig.draft\nfive", "{");
		assert.equal(draftsOf("five").get(), undefined);
	});

	it("aren't forgotten by another panel on the same design", () => {
		const one = draftsOf("six");
		const other = draftsOf("six");
		one.set(A);
		other.set(undefined);
		assert.deepEqual(draftsOf("six").get(), A);
	});
});
