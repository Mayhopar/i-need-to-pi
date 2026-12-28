// Sealing and signing with what the browser has (WebCrypto), for a device of one person: no Pi here, no page. Bytes are
// `Uint8Array`s; what goes over the wire is base64url text.
//
// - A key for a device is sealed with HPKE (RFC 9180), base mode, one message: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256,
//   AES-256-GCM.
// - A device signs with Ed25519.
// - A message or a picture is encrypted with its conversation's key by AES-256-GCM, what it belongs to authenticated.

export type Bytes = Uint8Array<ArrayBuffer>;

/** A device's two pairs: what it signs with, and what others seal for it with. */
export type Keys = { readonly sign: CryptoKeyPair; readonly seal: CryptoKeyPair };

/** A device's public keys, as everyone sees them. */
export type Card = { readonly sign: string; readonly seal: string };

const { subtle } = globalThis.crypto;

/** `text` in UTF-8. */
export const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;

/** `parts`, one after the other. */
export function joined(...parts: readonly Uint8Array[]): Bytes {
	const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}

/** Bytes as base64url, without padding. */
export function toText(bytes: Uint8Array): string {
	let binary = "";
	// In pieces: a picture's bytes are too many arguments for one call.
	for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** What `toText` wrote; throws on anything else. */
export function fromText(text: string): Bytes {
	if (!/^[\w-]*$/.test(text)) throw new Error("talk: not base64url");
	return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (each) => each.charCodeAt(0));
}

export async function sha256(bytes: Uint8Array): Promise<Bytes> {
	return new Uint8Array(await subtle.digest("SHA-256", bytes as Bytes));
}

/** `length` random bytes. */
export const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

// --- a device's keys -----------------------------------------------------------------------------------------------

/** New pairs for a device; their private halves never leave the browser's keeping. */
export async function newKeys(): Promise<Keys> {
	return {
		sign: (await subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair,
		seal: (await subtle.generateKey({ name: "X25519" }, false, ["deriveBits"])) as CryptoKeyPair,
	};
}

const raw = async (key: CryptoKey): Promise<Bytes> => new Uint8Array(await subtle.exportKey("raw", key));

/** The public halves of `keys`. */
export async function cardOf(keys: Keys): Promise<Card> {
	return { sign: toText(await raw(keys.sign.publicKey)), seal: toText(await raw(keys.seal.publicKey)) };
}

/** A device's name in every row: made of its keys, so nobody can put other keys under it. */
export async function deviceId(card: Card): Promise<string> {
	return toText(await sha256(utf8(`talk/1|device|${card.sign}|${card.seal}`))).slice(0, 22);
}

/** The device's signature of `statement`. */
export async function signed(keys: Keys, statement: string): Promise<string> {
	return toText(new Uint8Array(await subtle.sign("Ed25519", keys.sign.privateKey, utf8(statement))));
}

/** Whether `signature` is `card`'s device's of `statement`; anything malformed is not. */
export async function checked(card: Card, statement: string, signature: string): Promise<boolean> {
	try {
		const key = await subtle.importKey("raw", fromText(card.sign), "Ed25519", false, ["verify"]);
		return await subtle.verify("Ed25519", key, fromText(signature), utf8(statement));
	} catch {
		return false;
	}
}

// --- HPKE (RFC 9180, sections 4, 5.1 and 6.1) ------------------------------------------------------------------------

const KEM = joined(utf8("KEM"), Uint8Array.of(0, 0x20));
const SUITE = joined(utf8("HPKE"), Uint8Array.of(0, 0x20, 0, 1, 0, 2));
const NONE = new Uint8Array(0);
/** An HMAC with no salt has a key of zeros (RFC 5869), which every browser imports; an empty one, not all do. */
const NO_SALT = new Uint8Array(32);

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Bytes> {
	const imported = await subtle.importKey("raw", key as Bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	return new Uint8Array(await subtle.sign("HMAC", imported, data as Bytes));
}

const extract = (suite: Uint8Array, salt: Uint8Array, label: string, secret: Uint8Array) =>
	hmac(salt.length === 0 ? NO_SALT : salt, joined(utf8("HPKE-v1"), suite, utf8(label), secret));

/** At most 32 bytes: one block of the RFC's expand. */
async function expand(suite: Uint8Array, prk: Uint8Array, label: string, info: Uint8Array, length: number) {
	const about = joined(Uint8Array.of(0, length), utf8("HPKE-v1"), suite, utf8(label), info, Uint8Array.of(1));
	return (await hmac(prk, about)).slice(0, length);
}

/** The key and the nonce of the one message between an ephemeral pair and a device (`dh`: their shared secret). */
async function schedule(dh: Uint8Array, enc: Uint8Array, to: Uint8Array, info: Uint8Array) {
	const shared = await expand(KEM, await extract(KEM, NONE, "eae_prk", dh), "shared_secret", joined(enc, to), 32);
	const context = joined(
		Uint8Array.of(0),
		await extract(SUITE, NONE, "psk_id_hash", NONE),
		await extract(SUITE, NONE, "info_hash", info),
	);
	const secret = await extract(SUITE, shared, "secret", NONE);
	return {
		key: await expand(SUITE, secret, "key", context, 32),
		nonce: await expand(SUITE, secret, "base_nonce", context, 12),
	};
}

const gcm = (key: Uint8Array, use: "encrypt" | "decrypt") =>
	subtle.importKey("raw", key as Bytes, "AES-GCM", false, [use]);

/** Seals `plain` for the device whose sealing key is `to`; `info`: what it is about, needed to open it. */
export async function seal(to: Uint8Array, info: Uint8Array, plain: Uint8Array): Promise<Bytes> {
	const own = (await subtle.generateKey({ name: "X25519" }, false, ["deriveBits"])) as CryptoKeyPair;
	const theirs = await subtle.importKey("raw", to as Bytes, "X25519", false, []);
	const dh = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: theirs }, own.privateKey, 256));
	const enc = await raw(own.publicKey);
	const { key, nonce } = await schedule(dh, enc, to, info);
	const box = await subtle.encrypt({ name: "AES-GCM", iv: nonce }, await gcm(key, "encrypt"), plain as Bytes);
	return joined(enc, new Uint8Array(box));
}

/**
 * Opens what was sealed for `own`; rejects for another device's, another `info`'s or a changed box. `aad`: what the
 * RFC's published vectors have beside `info`; `seal` has none.
 */
export async function open(
	own: CryptoKeyPair,
	info: Uint8Array,
	box: Uint8Array,
	aad: Uint8Array = NONE,
): Promise<Bytes> {
	const enc = box.slice(0, 32) as Bytes;
	const theirs = await subtle.importKey("raw", enc, "X25519", false, []);
	const dh = new Uint8Array(await subtle.deriveBits({ name: "X25519", public: theirs }, own.privateKey, 256));
	const { key, nonce } = await schedule(dh, enc, await raw(own.publicKey), info);
	const sealed = box.slice(32) as Bytes;
	const params = { name: "AES-GCM", iv: nonce, additionalData: aad as Bytes };
	return new Uint8Array(await subtle.decrypt(params, await gcm(key, "decrypt"), sealed));
}

// --- messages and pictures -------------------------------------------------------------------------------------------

/** Encrypts `plain` with a conversation's key; `about` says what it is, and has to be the same to read it. */
export async function encrypt(key: Uint8Array, about: string, plain: Uint8Array): Promise<Bytes> {
	const iv = random(12);
	const params = { name: "AES-GCM", iv, additionalData: utf8(about) };
	return joined(iv, new Uint8Array(await subtle.encrypt(params, await gcm(key, "encrypt"), plain as Bytes)));
}

/** What `encrypt` made; rejects with another key, another `about` or a changed byte. */
export async function decrypt(key: Uint8Array, about: string, sealed: Uint8Array): Promise<Bytes> {
	const params = { name: "AES-GCM", iv: sealed.slice(0, 12) as Bytes, additionalData: utf8(about) };
	const body = sealed.slice(12) as Bytes;
	return new Uint8Array(await subtle.decrypt(params, await gcm(key, "decrypt"), body));
}

// --- the recovery code -----------------------------------------------------------------------------------------------

/** Crockford's base32: no I, L, O or U. */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 128 bits in letters of five. */
const CODE_LETTERS = 26;

/** A new recovery code: 128 random bits, in groups of four. */
export function newCode(): string {
	let bits = 0n;
	for (const byte of random(16)) bits = (bits << 8n) | BigInt(byte);
	bits <<= 2n;
	let code = "";
	for (let at = CODE_LETTERS - 1; at >= 0; at--) code += LETTERS[Number((bits >> BigInt(at * 5)) & 31n)];
	return code.replace(/.{4}(?=.)/g, "$&-");
}

/** The pairs a recovery code stands for, however it was typed; `undefined`: no code. */
export async function keysOfCode(code: string): Promise<Keys | undefined> {
	const letters = code.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replaceAll("O", "0");
	if (letters.length !== CODE_LETTERS || [...letters].some((each) => !LETTERS.includes(each))) return undefined;
	const secret = utf8(letters);
	const seed = async (use: string) => hmac(await sha256(joined(utf8("talk/1|code|"), secret)), utf8(use));
	return {
		sign: await pairOf("Ed25519", 0x70, await seed("sign"), ["sign"], ["verify"]),
		seal: await pairOf("X25519", 0x6e, await seed("seal"), ["deriveBits"], []),
	};
}

/** The pair whose private half is `seed` (RFC 8410's PKCS #8 form; `last`: the algorithm's last number). */
export async function pairOf(
	name: "Ed25519" | "X25519",
	last: number,
	seed: Uint8Array,
	use: readonly KeyUsage[],
	theirs: readonly KeyUsage[],
): Promise<CryptoKeyPair> {
	const head = Uint8Array.of(0x30, 0x2e, 2, 1, 0, 0x30, 5, 6, 3, 0x2b, 0x65, last, 4, 0x22, 4, 0x20);
	const pkcs8 = joined(head, seed);
	// The public half is only told by an extractable key's export; the one kept is not extractable.
	const { x } = await subtle.exportKey("jwk", await subtle.importKey("pkcs8", pkcs8, name, true, use));
	return {
		privateKey: await subtle.importKey("pkcs8", pkcs8, name, false, use),
		publicKey: await subtle.importKey("raw", fromText(x as string), name, true, theirs),
	};
}

/** How much work one guess at a number costs whoever looks for other keys that give the same one. */
const ROUNDS = 1_000_000;
const numbers = new Map<string, Promise<string>>();

/**
 * Three groups of four digits that stand for `about`, to be compared by people. Twelve digits alone could be matched by
 * trying keys; each try here is a million hashes (half a second on a laptop, once: kept for the page's life).
 */
export function digitsOf(about: string): Promise<string> {
	const there = numbers.get(about);
	if (there !== undefined) return there;
	const made = (async () => {
		const secret = await subtle.importKey("raw", utf8(about), "PBKDF2", false, ["deriveBits"]);
		const params = { name: "PBKDF2", hash: "SHA-512", salt: utf8("talk/1|digits"), iterations: ROUNDS };
		const bytes = new Uint8Array(await subtle.deriveBits(params, secret, 120));
		const groups: string[] = [];
		for (let at = 0; at < 15; at += 5) {
			const number = bytes.subarray(at, at + 5).reduce((value, byte) => value * 256 + byte, 0);
			groups.push(String(number % 10_000).padStart(4, "0"));
		}
		return groups.join(" ");
	})();
	numbers.set(about, made);
	return made;
}
