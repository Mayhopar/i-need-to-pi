import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { counting, type Device } from "../devices.ts";

const device = (id: string, more: Partial<Device>): Device => ({
	...{
		id,
		person: "oleg",
		seal: id,
		name: id,
		at: 1,
		since: 0,
		signIn: `s-${id}`,
		provider: "radius",
		allowed: false,
		asked: 0,
	},
	...more,
});
const ids = (devices: readonly Device[], ...signIns: string[]) =>
	counting(devices, new Set(signIns)).map(({ id }) => id);

describe("which devices count", () => {
	it("a device counts while its sign-in is there", () => {
		const all = [
			device("mac", { allowed: true }),
			device("phone", {}),
			device("test", { provider: "", allowed: true }),
		];
		assert.deepEqual(ids(all, "s-mac", "s-phone"), ["mac", "phone", "test"]);
		assert.deepEqual(ids(all, "s-phone"), ["phone", "test"]);
		assert.deepEqual(ids(all), ["test"]);
	});

	it("a sign-in by the account counts by itself, a link from the machine only as the first or once allowed", () => {
		const all = [
			device("account", {}),
			// A link the person made on their own page, and an invite's.
			device("link", { provider: "link" }),
			device("invite", { provider: "invite" }),
			device("machine", { provider: "owner", asked: 5 }),
			device("allowed", { provider: "owner", allowed: true }),
			device("unknown", { provider: "" }),
		];
		const signIns = all.map(({ signIn }) => signIn);
		assert.deepEqual(ids(all, ...signIns), ["account", "link", "invite", "allowed"]);
	});
});
