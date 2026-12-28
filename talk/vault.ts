// What this browser keeps for Talk: the device's own keys and what it has seen of others' devices, in a database of the
// Pi's address, per person. The private halves can't be read out of it by the page's code either (crypto.ts makes them
// so). A browser that keeps nothing (a private window, storage switched off) has no device here.

import { type Keys, newKeys } from "./crypto.ts";
import type { Vault } from "./line.ts";

const NAME = "local.talk";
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

const read = async (key: string): Promise<unknown> =>
	done((await database()).transaction(STORE).objectStore(STORE).get(key));

/** Writes `value` where nothing is yet, in one transaction: two tabs end up with one. Answers what is there. */
async function first(key: string, value: Keys): Promise<Keys> {
	const store = (await database()).transaction(STORE, "readwrite").objectStore(STORE);
	const there = (await done(store.get(key))) as Keys | undefined;
	if (there !== undefined) return there;
	await done(store.put(value, key));
	return value;
}

const vaults = new Map<string, Vault>();

/** Person `person`'s keeping in this browser. */
export function vaultOf(person: string): Vault {
	const there = vaults.get(person);
	if (there !== undefined) return there;
	let keys: Promise<Keys | undefined> | undefined;
	const make = async (): Promise<Keys | undefined> => {
		try {
			const kept = (await read(`keys ${person}`)) as Keys | undefined;
			if (kept !== undefined) return kept;
			const made = await first(`keys ${person}`, await newKeys());
			// Asked of the browser, which may say no: a cleared one is a new device. Firefox would ask the person.
			if (!navigator.userAgent.includes("Firefox")) void navigator.storage?.persist?.().catch(() => false);
			return made;
		} catch {
			// No Ed25519 or X25519 in this browser, or nowhere to keep them.
			return undefined;
		}
	};
	const made: Vault = {
		keys: () => {
			keys ??= make();
			return keys;
		},
		renew: () => {
			keys = (async () => {
				try {
					const next = await newKeys();
					const store = (await database()).transaction(STORE, "readwrite").objectStore(STORE);
					await done(store.put(next, `keys ${person}`));
					return next;
				} catch {
					return undefined;
				}
			})();
			return keys;
		},
		recall: async (name) => (await read(`${name} ${person}`)) as string | undefined,
		remember: async (name, value) => {
			const store = (await database()).transaction(STORE, "readwrite").objectStore(STORE);
			if (value === undefined) await done(store.delete(`${name} ${person}`));
			else await done(store.put(value, `${name} ${person}`));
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
