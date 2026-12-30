// What this browser keeps for Talk: the device's own pair of keys, in a database of the Pi's address, per person. The
// private half can't be read out of it by the page's code either (crypto.ts makes it so). A browser that keeps nothing
// (a private window, storage switched off) has no device here.

import { newKeys } from "./crypto.ts";
import type { Vault } from "./line.ts";

const NAME = "forktheseguys.talk";
const STORE = "kept";

const done = <T>(request: IDBRequest<T>): Promise<T> =>
	new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

let opened: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
	opened ??= (async () => {
		const request = indexedDB.open(NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		const base = await done(request);
		// Another tab wants a newer version, or the browser cleared it: opened anew at the next use.
		base.onversionchange = () => {
			base.close();
			opened = undefined;
		};
		base.onclose = () => {
			opened = undefined;
		};
		return base;
	})();
	opened.catch(() => {
		opened = undefined;
	});
	return opened;
}

/** The pair kept as `key`; `null` is what WebKit gives for a kind of key it can't store. */
const pairAt = async (store: IDBObjectStore, key: string): Promise<CryptoKeyPair | undefined> =>
	((await done(store.get(key))) as CryptoKeyPair | null | undefined) ?? undefined;

const read = async (key: string) => pairAt((await database()).transaction(STORE).objectStore(STORE), key);

/** Writes `value` where nothing is yet, in one transaction: two tabs end up with one. */
async function first(key: string, value: CryptoKeyPair): Promise<void> {
	const store = (await database()).transaction(STORE, "readwrite").objectStore(STORE);
	if ((await pairAt(store, key)) === undefined) await done(store.put(value, key));
}

const vaults = new Map<string, Vault>();

/** Person `person`'s keeping in this browser. */
export function vaultOf(person: string): Vault {
	const there = vaults.get(person);
	if (there !== undefined) return there;
	let keys: Promise<CryptoKeyPair | undefined> | undefined;
	const make = async (): Promise<CryptoKeyPair | undefined> => {
		try {
			const name = `pair ${person}`;
			const kept = await read(name);
			if (kept !== undefined) return kept;
			await first(name, await newKeys());
			// As the browser gives it back: one that can't would be another device at each reload.
			const made = await read(name);
			// Asked of the browser, which may say no: a cleared one is a new device. Firefox would ask the person.
			if (!navigator.userAgent.includes("Firefox")) void navigator.storage?.persist?.().catch(() => false);
			return made;
		} catch {
			// Nowhere to keep them.
			return undefined;
		}
	};
	const made: Vault = {
		keys: () => {
			keys ??= make();
			return keys;
		},
	};
	vaults.set(person, made);
	return made;
}

const BROWSERS = [
	[/Edg\//, "Edge"],
	[/Firefox\/|FxiOS\//, "Firefox"],
	[/Chrome\/|CriOS\//, "Chrome"],
	[/Version\/.*Safari\//, "Safari"],
] as const;
const SYSTEMS = [
	[/iPhone/, "iPhone"],
	[/iPad/, "iPad"],
	[/Android/, "Android"],
	[/Mac OS X|Macintosh/, "Mac"],
	[/Windows/, "Windows"],
	[/Linux|X11/, "Linux"],
] as const;

/** What this browser calls itself: "Chrome on Mac"; the Mac app's page names no browser: "Pi on Mac". */
export function deviceName(agent = navigator.userAgent): string {
	const of = (names: readonly (readonly [RegExp, string])[]) => names.find(([is]) => is.test(agent))?.[1];
	return `${of(BROWSERS) ?? "Pi"} on ${of(SYSTEMS) ?? "a computer"}`;
}
