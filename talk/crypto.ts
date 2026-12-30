// Sealing with what the browser has (WebCrypto), for a device of one person: no Pi here, no page. Bytes are
// `Uint8Array`s; what goes over the wire is base64url text.
//
// - A key for a device is sealed with HPKE (RFC 9180), base mode, one message: DHKEM(P-256, HKDF-SHA256), HKDF-SHA256,
//   AES-256-GCM.
// - A message or a picture is encrypted with its conversation's key by AES-256-GCM, what it belongs to authenticated.

type Bytes = Uint8Array<ArrayBuffer>;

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

async function sha256(bytes: Uint8Array): Promise<Bytes> {
	return new Uint8Array(await subtle.digest("SHA-256", bytes as Bytes));
}

/** `length` random bytes. */
export const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

// --- a device's keys -----------------------------------------------------------------------------------------------

/** P-256 and not X25519: WebKit (Safari, the Mac app) can't keep a pair of that in IndexedDB, it gives back `null`. */
const CURVE = { name: "ECDH", namedCurve: "P-256" };
/** The length of a public key: a point, uncompressed. */
const POINT = 65;

/** A new pair for a device; its private half never leaves the browser's keeping. */
export const newKeys = async (): Promise<CryptoKeyPair> => subtle.generateKey(CURVE, false, ["deriveBits"]);

const raw = async (key: CryptoKey): Promise<Bytes> => new Uint8Array(await subtle.exportKey("raw", key));

/** The public half of `keys`, which others seal for the device with. */
export const sealOf = async (keys: CryptoKeyPair): Promise<string> => toText(await raw(keys.publicKey));

/** A device's name in every row: made of its key, so nobody can put another key under it. */
export const deviceId = async (seal: string): Promise<string> =>
	toText(await sha256(utf8(`talk/1|device|${seal}`))).slice(0, 22);

// --- HPKE (RFC 9180, sections 4, 5.1 and 6.1) ------------------------------------------------------------------------

const KEM = joined(utf8("KEM"), Uint8Array.of(0, 0x10));
const SUITE = joined(utf8("HPKE"), Uint8Array.of(0, 0x10, 0, 1, 0, 2));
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
	const common = await expand(KEM, await extract(KEM, NONE, "eae_prk", dh), "shared_secret", joined(enc, to), 32);
	const context = joined(
		Uint8Array.of(0),
		await extract(SUITE, NONE, "psk_id_hash", NONE),
		await extract(SUITE, NONE, "info_hash", info),
	);
	const secret = await extract(SUITE, common, "secret", NONE);
	return {
		key: await expand(SUITE, secret, "key", context, 32),
		nonce: await expand(SUITE, secret, "base_nonce", context, 12),
	};
}

/** What `own` and the owner of public key `theirs` have in common. */
async function shared({ privateKey }: CryptoKeyPair, theirs: Uint8Array): Promise<Bytes> {
	const other = await subtle.importKey("raw", theirs as Bytes, CURVE, false, []);
	return new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: other }, privateKey, 256));
}

const gcm = (key: Uint8Array, use: "encrypt" | "decrypt") =>
	subtle.importKey("raw", key as Bytes, "AES-GCM", false, [use]);

/** Seals `plain` for the device whose sealing key is `to`; `info`: what it is about, needed to open it. */
export async function seal(to: Uint8Array, info: Uint8Array, plain: Uint8Array): Promise<Bytes> {
	const own = await newKeys();
	const dh = await shared(own, to);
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
	const enc = box.slice(0, POINT);
	const dh = await shared(own, enc);
	const { key, nonce } = await schedule(dh, enc, await raw(own.publicKey), info);
	const sealed = box.slice(POINT) as Bytes;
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
