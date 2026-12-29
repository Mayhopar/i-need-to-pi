// Whose device it is, by Pi's own sign-ins, and which of a person's devices count. No Pi here, no page.

/** A browser of `person`'s, as the server keeps it: one list a person, the same for all their conversations. */
export type Device = {
	/** Made of `seal` (crypto.ts). */
	readonly id: string;
	readonly person: string;
	/** Its public key: what others seal for it with. */
	readonly seal: string;
	/** What it calls itself: "Chrome on Windows". */
	readonly name: string;
	/** When it first came. */
	readonly at: number;
	/** When it first counted; 0: it never did. */
	readonly since: number;
	/** The sign-in it uses now. */
	readonly signIn: string;
	/**
	 * That sign-in's provider, "owner" also for a link the Pi's owner made in a browser of theirs (server.ts); "": Pi's
	 * sign-ins don't know it (another plugin's authenticator, a test's).
	 */
	readonly provider: string;
	/** It came as the person's very first and to add a contact, was allowed on one that counts, or by its own press while none did. */
	readonly allowed: boolean;
	/** When it asked to be allowed; 0: it doesn't. */
	readonly asked: number;
};

/** A sign-in through the account, or by a link only the person can have made; not one any program on the Pi's machine can make. */
export const isAccount = (provider: string): boolean => provider !== "" && provider !== "owner";

/** Whether the device's sign-in is there still; `signIns`: the ids of those there are now. */
export const isThere = ({ provider, signIn }: Device, signIns: ReadonlySet<string>): boolean =>
	provider === "" || signIns.has(signIn);

/** Those that count: a key is sealed for them. */
export const counting = <D extends Device>(devices: readonly D[], signIns: ReadonlySet<string>): D[] =>
	devices.filter((device) => isThere(device, signIns) && (isAccount(device.provider) || device.allowed));

/** What is sealed for device `id` to show that a browser has its key (own.ts's `enter`). */
export const enterAbout = (id: string) => `talk/1|enter|${id}`;

/** What is sealed for device `device`: key `n` of conversation `thing`. */
export const boxAbout = (thing: string, n: number, device: string) => `talk/1|key|${thing}|${n}|${device}`;
