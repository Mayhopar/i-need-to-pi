import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	decrypt,
	deviceId,
	encrypt,
	fromText,
	joined,
	newKeys,
	open,
	random,
	seal,
	sealOf,
	toText,
	utf8,
} from "../crypto.ts";

const hex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (each) => Number.parseInt(each, 16));

describe("sealing for a device", () => {
	it("opens the published vector of HPKE's suite (base mode, P-256, SHA-256, AES-256-GCM)", async () => {
		// cfrg/draft-irtf-cfrg-hpke, test-vectors.json: mode 0, kem 16, kdf 1, aead 2, its first encryption.
		const secret = hex("317f915db7bc629c48fe765587897e01e282d3e8445f79f27f65d031a88082b2");
		const point = hex(
			"04abc7e49a4c6b3566d77d0304addc6ed0e98512ffccf505e6a8e3eb25c685136f853148544876de76c0f2ef99cdc3a05ccf5ded7860c7c021238f9e2073d2356c",
		);
		const curve = { name: "ECDH", namedCurve: "P-256" };
		const [x, y] = [toText(point.slice(1, 33)), toText(point.slice(33))];
		const jwk = { kty: "EC", crv: "P-256", x, y, d: toText(secret) };
		const pair = {
			privateKey: await crypto.subtle.importKey("jwk", jwk, curve, false, ["deriveBits"]),
			publicKey: await crypto.subtle.importKey("raw", point, curve, true, []),
		};
		const box = joined(
			hex(
				"04c06b4f6bebc7bb495cb797ab753f911aff80aefb86fd8b6fcc35525f3ab5f03e0b21bd31a86c6048af3cb2d98e0d3bf01da5cc4c39ff5370d331a4f1f7d5a4e0",
			),
			hex("58c61a45059d0c5704560e9d88b564a8b63f1364b8d1fcb3c4c6ddc1d291742465e902cd216f8908da49f8f96f"),
		);
		const plain = await open(pair, hex("4f6465206f6e2061204772656369616e2055726e"), box, hex("436f756e742d30"));
		assert.equal(new TextDecoder().decode(plain), "Beauty is truth, truth beauty");
	});

	it("is opened by that device, for that use, unchanged, and by nothing else", async () => {
		const [ann, bo] = [await newKeys(), await newKeys()];
		const to = fromText(await sealOf(ann));
		const key = random(32);
		const box = await seal(to, utf8("one"), key);
		assert.deepEqual(await open(ann, utf8("one"), box), key);
		await assert.rejects(open(bo, utf8("one"), box));
		await assert.rejects(open(ann, utf8("two"), box));
		for (const at of [0, 40, 70, box.length - 1]) {
			const changed = box.slice();
			changed[at]! ^= 1;
			await assert.rejects(open(ann, utf8("one"), changed));
		}
		assert.notDeepEqual(await seal(to, utf8("one"), key), box);
	});

	it("never gives a device's private keys out", async () => {
		const keys = await newKeys();
		assert.equal(keys.privateKey.extractable, false);
		await assert.rejects(crypto.subtle.exportKey("pkcs8", keys.privateKey));
	});
});

describe("a device's name", () => {
	it("is made of its key", async () => {
		const [ann, bo] = [await sealOf(await newKeys()), await sealOf(await newKeys())];
		assert.match(await deviceId(ann), /^[\w-]{22}$/);
		assert.equal(await deviceId(ann), await deviceId(ann));
		assert.notEqual(await deviceId(ann), await deviceId(bo));
	});
});

describe("a message's encryption", () => {
	it("is read with its key and what it is about, unchanged", async () => {
		const key = random(32);
		const sealed = await encrypt(key, "message 1", utf8("héllo 👋"));
		assert.equal(new TextDecoder().decode(await decrypt(key, "message 1", sealed)), "héllo 👋");
		await assert.rejects(decrypt(key, "message 2", sealed));
		await assert.rejects(decrypt(random(32), "message 1", sealed));
		await assert.rejects(decrypt(key, "message 1", sealed.slice(0, 5)));
	});

	it("carries a picture's worth of bytes as text and back", () => {
		const bytes = new Uint8Array(3_000_001).map((_each, at) => at % 251);
		assert.deepEqual(fromText(toText(bytes)), bytes);
		assert.throws(() => fromText("a+b/"));
	});
});
