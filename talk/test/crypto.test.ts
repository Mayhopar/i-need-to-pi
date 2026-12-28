import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	cardOf,
	checked,
	decrypt,
	deviceId,
	digits,
	encrypt,
	fromText,
	joined,
	keysOfCode,
	newCode,
	newKeys,
	open,
	pairOf,
	random,
	seal,
	signed,
	toText,
	utf8,
} from "../crypto.ts";

const hex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (each) => Number.parseInt(each, 16));

describe("sealing for a device", () => {
	it("opens the published vector of HPKE's suite (base mode, X25519, SHA-256, AES-256-GCM)", async () => {
		// cfrg/draft-irtf-cfrg-hpke, test-vectors.json: mode 0, kem 32, kdf 1, aead 2, its first encryption.
		const secret = hex("497b4502664cfea5d5af0b39934dac72242a74f8480451e1aee7d6a53320333d");
		const pair = await pairOf("X25519", 0x6e, secret, ["deriveBits"], []);
		const box = joined(
			hex("6c93e09869df3402d7bf231bf540fadd35cd56be14f97178f0954db94b7fc256"),
			hex("e5d84cd531cfb583096e7cfa9641bd3079cf3a91cda813c52deb5f512be9931980a41de125a925cdad859d5b7a"),
		);
		const plain = await open(pair, hex("4f6465206f6e2061204772656369616e2055726e"), box, hex("436f756e742d30"));
		assert.equal(new TextDecoder().decode(plain), "Beauty is truth, truth beauty");
	});

	it("is opened by that device, for that use, unchanged, and by nothing else", async () => {
		const [ann, bo] = [await newKeys(), await newKeys()];
		const to = fromText((await cardOf(ann)).seal);
		const key = random(32);
		const box = await seal(to, utf8("one"), key);
		assert.deepEqual(await open(ann.seal, utf8("one"), box), key);
		await assert.rejects(open(bo.seal, utf8("one"), box));
		await assert.rejects(open(ann.seal, utf8("two"), box));
		for (const at of [0, 40, box.length - 1]) {
			const changed = box.slice();
			changed[at]! ^= 1;
			await assert.rejects(open(ann.seal, utf8("one"), changed));
		}
		assert.notDeepEqual(await seal(to, utf8("one"), key), box);
	});

	it("never gives a device's private keys out", async () => {
		const keys = await newKeys();
		for (const pair of [keys.sign, keys.seal]) {
			assert.equal(pair.privateKey.extractable, false);
			await assert.rejects(crypto.subtle.exportKey("pkcs8", pair.privateKey));
		}
	});
});

describe("a signature", () => {
	it("is the device's, of those words", async () => {
		const [ann, bo] = [await newKeys(), await newKeys()];
		const card = await cardOf(ann);
		const signature = await signed(ann, "let in");
		assert.equal(await checked(card, "let in", signature), true);
		assert.equal(await checked(card, "let in ", signature), false);
		assert.equal(await checked(await cardOf(bo), "let in", signature), false);
		for (const bad of ["", "%%", "AAAA", `${signature}AAAA`]) assert.equal(await checked(card, "let in", bad), false);
		assert.equal(await checked({ sign: "short", seal: card.seal }, "let in", signature), false);
	});

	it("names a device by its keys", async () => {
		const [ann, bo] = [await cardOf(await newKeys()), await cardOf(await newKeys())];
		assert.match(await deviceId(ann), /^[\w-]{22}$/);
		assert.equal(await deviceId(ann), await deviceId({ ...ann }));
		assert.notEqual(await deviceId(ann), await deviceId({ ...ann, seal: bo.seal }));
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

describe("the recovery code", () => {
	it("stands for the same keys however it is typed", async () => {
		const code = newCode();
		assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/);
		const keys = await keysOfCode(code);
		assert.ok(keys);
		const card = await cardOf(keys);
		const typed = code.toLowerCase().replaceAll("-", " ").replaceAll("1", "l").replaceAll("0", "o");
		assert.deepEqual(await cardOf((await keysOfCode(typed))!), card);
		assert.equal(await checked(card, "yes", await signed(keys, "yes")), true);
		const key = random(32);
		assert.deepEqual(await open(keys.seal, utf8("x"), await seal(fromText(card.seal), utf8("x"), key)), key);
		assert.notEqual(newCode(), code);
	});

	it("is no code with a letter too many, too few or unknown", async () => {
		const code = newCode();
		for (const bad of ["", code.slice(1), `${code}0`, `U${code.slice(1)}`, "é".repeat(26)])
			assert.equal(await keysOfCode(bad), undefined);
	});
});

describe("the short code", () => {
	it("is the same from both sides and changes with either device", async () => {
		const [a, b, c] = [await cardOf(await newKeys()), await cardOf(await newKeys()), await cardOf(await newKeys())];
		const code = await digits(a, b);
		assert.match(code, /^(\d{5} ){4}\d{5}$/);
		assert.equal(await digits(b, a), code);
		assert.notEqual(await digits(a, c), code);
		assert.notEqual(await digits(c, b), code);
	});
});
