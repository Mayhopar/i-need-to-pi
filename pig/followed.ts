// A file or a folder of a machine, followed: read at once, and again whenever the machine's watcher tells of a change. A
// watcher now and then tells nothing at all (seen on a Mac under load), so it is looked at every other second too.

import type { Context, FollowAttachment, FollowObserver } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

const LOOK_EVERY_MS = 2000;

/**
 * Follows `path` on `env`: what `read` answers at once and after every change, given to `observer` where it differs from
 * the last. `glance`: a cheaper read for the looks nobody asked for; `read` without one.
 */
export async function followed<T>(
	env: Pick<ExecutionEnv, "watch">,
	path: string,
	{ read, glance = read }: { read(ctx: Context): Promise<T>; glance?(ctx: Context): Promise<T> },
	observer: FollowObserver<unknown>,
	ctx: Context,
): Promise<FollowAttachment<T>> {
	const failed = (error: unknown) => observer.end({ kind: "failed", error });
	let told: string | undefined;
	// One after the other, or an older answer could come last; changes during a read are one more read.
	let waiting = false;
	let last: Promise<void> = Promise.resolve();
	const again = (how: (ctx: Context) => Promise<T>) => {
		if (waiting) return;
		waiting = true;
		last = last
			.then(() => {
				waiting = false;
				return how(ctx);
			})
			.then((value) => {
				const text = JSON.stringify(value);
				if (text === told) return;
				told = text;
				observer.advance({ kind: "value", value, ops: [["r", value as never]], retired: false }, ctx);
			})
			.catch(failed);
	};
	// The watch before the read: a change between the two is not missed.
	const watching = await env.watch(
		[{ path }],
		(change) => (change.kind === "failed" ? failed(change.error) : again(read)),
		ctx,
	);
	if (!watching.ok) throw watching.error;
	const value = await read(ctx);
	told ??= JSON.stringify(value);
	const looks = setInterval(() => again(glance), LOOK_EVERY_MS);
	return {
		value,
		detach: () => {
			clearInterval(looks);
			void watching.value.stop(ctx);
		},
	};
}
