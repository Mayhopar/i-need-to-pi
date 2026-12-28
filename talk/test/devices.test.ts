import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardOf, deviceId, type Keys, newKeys, signed } from "../crypto.ts";
import {
	type Device,
	guestDevices,
	guestList,
	hostDevices,
	hostList,
	lettingIn,
	rooting,
	rootOf,
	takingOut,
} from "../devices.ts";

type Owned = { readonly keys: Keys; readonly row: Device };
let clock = 0;

async function device(name: string, kind: Device["kind"] = "browser"): Promise<Owned> {
	const keys = await newKeys();
	const card = await cardOf(keys);
	return { keys, row: { ...card, id: await deviceId(card), name, kind, at: ++clock } };
}
const letIn = async (list: string, who: Owned, by: Owned): Promise<Owned> => ({
	...who,
	row: { ...who.row, letIn: { by: by.row.id, signature: await signed(by.keys, lettingIn(list, who.row)) } },
});
const takeOut = async (list: string, who: Owned, by: Owned): Promise<Owned> => ({
	...who,
	row: { ...who.row, takenOut: { by: by.row.id, signature: await signed(by.keys, takingOut(list, who.row)) } },
});
const names = (devices: readonly Device[]) => devices.map(({ name }) => name);
const rows = (...owned: Owned[]) => owned.map(({ row }) => row);

const HOST = hostList("oleg");
const THING = guestList("t1");

describe("the host's devices", () => {
	it("count from the first on, each let in by one before", async () => {
		const mac = await device("mac");
		const code = await letIn(HOST, await device("code", "code"), mac);
		const phone = await letIn(HOST, await device("phone"), mac);
		const tablet = await letIn(HOST, await device("tablet"), phone);
		const work = await letIn(HOST, await device("work"), code);
		const asks = await device("asks");
		const all = rows(tablet, work, asks, phone, code, mac);
		const stands = await hostDevices("oleg", all, {});
		assert.deepEqual(new Set(names(stands.in)), new Set(["mac", "code", "phone", "tablet", "work"]));
		assert.deepEqual(names(stands.waiting), ["asks"]);
		assert.equal(stands.first?.name, "mac");
	});

	it("don't count by a stranger's signature, another list's, or other keys under a name", async () => {
		const mac = await device("mac");
		const stranger = await device("stranger");
		const forged = await letIn(HOST, await device("forged"), stranger);
		const elsewhere = await letIn(THING, await device("elsewhere"), mac);
		const lying = { ...forged, row: { ...forged.row, letIn: { ...forged.row.letIn!, by: mac.row.id } } };
		const phone = await letIn(HOST, await device("phone"), mac);
		const swapped = { ...phone, row: { ...phone.row, seal: stranger.row.seal } };
		const stands = await hostDevices("oleg", rows(mac, stranger, forged, elsewhere, lying, swapped), {});
		assert.deepEqual(names(stands.in), ["mac"]);
		assert.ok(!names([...stands.in, ...stands.waiting]).includes("phone"));
	});

	it("taken out is out, what it let in before stays", async () => {
		const mac = await device("mac");
		const phone = await letIn(HOST, await device("phone"), mac);
		const lost = await takeOut(HOST, mac, phone);
		const stands = await hostDevices("oleg", rows(lost, phone), { first: mac.row.id });
		assert.deepEqual([names(stands.in), names(stands.out), stands.broken], [["phone"], ["mac"], false]);
		// The server forgets it: a device that saw it doesn't.
		const seen = await hostDevices("oleg", rows(mac, phone), { first: mac.row.id, out: [mac.row.id] });
		assert.deepEqual(names(seen.in), ["phone"]);
		// Taken out by nobody of the list: still in.
		const stranger = await device("stranger");
		const claimed = await hostDevices("oleg", rows(await takeOut(HOST, mac, stranger), phone, stranger), {});
		assert.ok(names(claimed.in).includes("mac"));
	});

	it("give a recovery code's own word for the first one", async () => {
		const [mac, code, intruder] = [await device("mac"), await device("code", "code"), await device("intruder")];
		const root = await signed(code.keys, rooting(HOST, mac.row.id));
		const all = [{ ...intruder.row, at: 0 }, mac.row, { ...code.row, root }];
		assert.equal((await rootOf(HOST, all, all[2]!))?.name, "mac");
		assert.equal(await rootOf(HOST, all, { ...code.row, root: await signed(intruder.keys, "x") }), undefined);
		assert.equal(await rootOf(HOST, all, code.row), undefined);
	});

	it("are broken when the first one known is not there", async () => {
		const [mac, other] = [await device("mac"), await device("other")];
		const stands = await hostDevices("oleg", rows(other), { first: mac.row.id });
		assert.deepEqual([stands.in, stands.broken], [[], true]);
		assert.deepEqual((await hostDevices("oleg", [], {})).in, []);
	});
});

describe("a guest's devices", () => {
	it("the first counts as it joins, a later one once the host let it in", async () => {
		const mac = await device("mac");
		const host = await hostDevices("oleg", rows(mac), {});
		const laptop = await device("laptop");
		const phone = await device("phone");
		// For the browser that added them, and for itself; to any other one it asks.
		for (const joins of ["any", laptop.row.id]) {
			const joined = await guestDevices("t1", rows(laptop, phone), host, {}, joins);
			assert.deepEqual([names(joined.in), names(joined.waiting)], [["laptop"], ["phone"]]);
		}
		for (const joins of [undefined, phone.row.id]) {
			const joined = await guestDevices("t1", rows(laptop, phone), host, {}, joins);
			assert.deepEqual([names(joined.in), names(joined.waiting)], [[], ["laptop", "phone"]]);
		}
		const signedLaptop = await letIn(THING, laptop, mac);
		const both = await guestDevices("t1", rows(signedLaptop, await letIn(THING, phone, mac)), host, {});
		assert.deepEqual(names(both.in), ["laptop", "phone"]);
		assert.equal(both.first?.name, "laptop");
	});

	it("one that comes after waits though the first one's row is gone or lost its signature", async () => {
		const mac = await device("mac");
		const host = await hostDevices("oleg", rows(mac), {});
		const laptop = await device("laptop");
		const intruder = await device("intruder");
		const known = { first: laptop.row.id };
		const gone = await guestDevices("t1", rows(intruder), host, known);
		assert.deepEqual([gone.in, gone.broken], [[], true]);
		const older = { ...intruder.row, at: 0 };
		const both = await guestDevices("t1", [older, laptop.row], host, known);
		assert.deepEqual([names(both.in), names(both.waiting)], [["laptop"], ["intruder"]]);
	});

	it("is not let in by itself, by a stranger or by one refused", async () => {
		const mac = await device("mac");
		const host = await hostDevices("oleg", rows(mac), {});
		const laptop = await letIn(THING, await device("laptop"), mac);
		const phone = await letIn(THING, await device("phone"), laptop);
		const refused = await device("refused");
		const stands = await guestDevices("t1", [...rows(laptop, phone), { ...refused.row, refused: true }], host, {});
		assert.deepEqual([names(stands.in), names(stands.waiting)], [["laptop"], ["phone"]]);
	});
});
