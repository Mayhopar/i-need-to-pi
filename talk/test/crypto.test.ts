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
	it("opens the published vector of HPKE's suite (base mode, X25519, SHA-256, AES-256-GCM)", async () => {
		// cfrg/draft-irtf-cfrg-hpke, test-vectors.json: mode 0, kem 32, kdf 1, aead 2, its first encryption.
		const secret = hex("497b4502664cfea5d5af0b39934dac72242a74f8480451e1aee7d6a53320333d");
		const pkcs8 = joined(hex("302e020100300506032b656e04220420"), secret);
		const take = (extractable: boolean) =>
			crypto.subtle.importKey("pkcs8", pkcs8, "X25519", extractable, ["deriveBits"]);
		const jwk = await crypto.subtle.exportKey("jwk", await take(true));
		const publicKey = await crypto.subtle.importKey("raw", fromText(jwk.x!), "X25519", true, []);
		const pair = { privateKey: await take(false), publicKey };
		const box = joined(
			hex("6c93e09869df3402d7bf231bf540fadd35cd56be14f97178f0954db94b7fc256"),
			hex("e5d84cd531cfb583096e7cfa9641bd3079cf3a91cda813c52deb5f512be9931980a41de125a925cdad859d5b7a"),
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
		for (const at of [0, 40, box.length - 1]) {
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
