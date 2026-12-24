// In a session's worker, while it is open anyway: folds each conversation's committed entries into turns (turns.ts) and
// reports the turns that changed to the server (`GraphFeed`), which keeps them for the page. Pi's own search plugin
// indexes transcripts the same way.
//
// At its start it reads back the newest entries of the main conversation and of each subagent not archived, a few
// pages at most; after that it reads nothing: Durable hands every commit's entries to its observer, which only records
// them. One report per conversation and round of commits, never from a timer. It keeps no worker open: a worker that
// stops before a report went out reports at its next start. Nothing here is the agent's work: a failure is reported
// once and waits for the next commit.

import { setTimeout as delay } from "node:timers/promises";
import {
	awaitWithContext,
	type Context,
	contribute,
	defineFacet,
	isChordError,
	type Reference,
	type RegistryValue,
	reportError,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type ConversationRecord,
	type Cursor,
	type EntryId,
	type EntryRecord,
	type Harness,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { GraphFeed, PANE_TURNS, SUBAGENT_TURNS } from "./own.ts";
import { graphPlugin } from "./plugin.ts";
import { type EntryLike, factsOf, fold, type Kept, type Sender } from "./turns.ts";

export default defineFacet((host) => {
	contribute(host, graphPlugin.id("reporter"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		self.onLive(async (ctx) => {
			// The graph is not a dependency of the session's work: its reporter can wait through a missing feed.
			const feed = runtime.value.host.hold(GraphFeed, {}, ctx);
			try {
				await follow(feed, harness, settings, ctx);
			} finally {
				feed.release();
			}
		});
	});
});

/** How long a wake waits for the rest of its round's commits, so a round is one report. */
const GATHER_MS = 250;
/** How long after a failed pass the one retry comes. */
const RETRY_MS = 2000;
/** How many entries one read takes (Durable materializes each whole, its tool output too). */
const READ_SIZE = 32;
/** The most entries a start reads back of the main conversation, and of a subagent. */
const MAIN_BACK = 160;
const SUBAGENT_BACK = 96;
/** The most entries waiting to be folded per conversation; past it the conversation is read again instead. */
const PENDING_MAX = 500;

const PASS_INTERRUPTED = new Error("graph: the harness or the feed changed during a pass");

async function follow(
	feed: Reference<typeof GraphFeed>,
	harness: RegistryValue<OpenHarness | undefined>,
	settings: RegistryValue<SessionSettings | null | undefined>,
	context: Context,
): Promise<void> {
	const reporter = new Reporter(feed);
	const stops: (() => Promise<unknown>)[] = [];
	try {
		const opened = await harness.watch(context);
		stops.push(() => opened.stop());
		opened.start(async () => reporter.attach(harness.value));
		reporter.attach(harness.value);
		const choices = await settings.watch(context);
		stops.push(() => choices.stop());
		let previous = choices.value?.known ? choices.value : undefined;
		choices.start(async (call) => {
			if (call.kind !== "value") return;
			const next = call.value?.known ? call.value : undefined;
			// Who is main and which subagents there are; a change of the session's defaults keeps the same map.
			if (
				next?.ended !== previous?.ended ||
				next?.main !== previous?.main ||
				next?.conversations !== previous?.conversations
			)
				reporter.rediscover();
			previous = next;
		});
		const connected = await feed.state.watch(context);
		stops.push(() => connected.stop());
		connected.start(async (call) => {
			if (call.kind !== "value") return;
			reporter.interrupt();
			// The server may have missed reports while the feed was away: every conversation whole again.
			if (call.value.kind === "live") reporter.resend();
		});
		await reporter.run(harness, settings, context);
	} catch (error) {
		if (!context.abortSignal?.aborted) throw error;
	} finally {
		reporter.close();
		await Promise.all(stops.map((stop) => stop()));
	}
}

/** One followed conversation. */
type Followed = {
	readonly record: ConversationRecord;
	/** Its turns as folded so far. */
	kept: Kept;
	/** Its first entry's time (0: unknown). */
	began: number;
	/** Whether its newest entries were read back; until then nothing is folded or reported. */
	booted: boolean;
	/** Committed entries not folded yet, oldest first. */
	pending: EntryRecord[];
	/** The turns to report: those changed since the last report that reached the server (`null`: all it keeps). */
	changed: Set<number> | null;
};

/** The reporter of one worker (see the file's head). */
class Reporter {
	readonly #feed: Reference<typeof GraphFeed>;
	#wake = Promise.withResolvers<void>();
	#discover = false;
	#followed = new Map<ConversationId, Followed>();
	#observation: { detach(): void } | undefined;
	#pass: ReturnType<typeof withCancel> | undefined;
	#failed = false;

	constructor(feed: Reference<typeof GraphFeed>) {
		this.#feed = feed;
	}

	/** Follows `harness`'s commits (none: nothing), from nothing: its conversations are found and read back anew. */
	attach(harness: OpenHarness | undefined): void {
		this.interrupt();
		this.#observation?.detach();
		this.#followed.clear();
		this.#observation = harness?.durable.observeCommits({
			// Only records: no read, no call, nothing that throws.
			advance: ({ changes }) => {
				for (const change of changes) {
					if (change.type === "conversation") this.rediscover();
					if (change.type !== "entry") continue;
					const followed = this.#followed.get(change.value.conversationId);
					if (followed === undefined) continue;
					if (followed.pending.length >= PENDING_MAX) {
						followed.pending = [];
						followed.booted = false;
					} else followed.pending.push(change.value);
					this.#wake.resolve();
				}
			},
			end: () => this.interrupt(),
		});
		this.rediscover();
	}

	rediscover(): void {
		this.#discover = true;
		this.#wake.resolve();
	}

	resend(): void {
		for (const followed of this.#followed.values()) followed.changed = null;
		this.#wake.resolve();
	}

	interrupt(): void {
		this.#pass?.cancel(PASS_INTERRUPTED);
	}

	close(): void {
		this.#observation?.detach();
	}

	async run(
		harness: RegistryValue<OpenHarness | undefined>,
		settings: RegistryValue<SessionSettings | null | undefined>,
		context: Context,
	): Promise<void> {
		let retry = false;
		for (;;) {
			if (retry) await this.#rest(RETRY_MS, context);
			else {
				await awaitWithContext(this.#wake.promise, context);
				await this.#rest(GATHER_MS, context);
			}
			this.#wake = Promise.withResolvers();
			const open = harness.value;
			const config = settings.value;
			if (
				this.#feed.state.value.kind !== "live" ||
				open === undefined ||
				open.closing ||
				!config?.known ||
				config.ended
			) {
				retry = false;
				continue;
			}
			const ok = await this.#attempt(open.durable, config, context);
			// One retry after a failure; a second one waits for the next commit or change.
			retry = !ok && !retry;
		}
	}

	/** Waits `ms`, or until the worker goes. */
	async #rest(ms: number, context: Context): Promise<void> {
		const timer = withCancel(context);
		try {
			await delay(ms, undefined, { signal: timer.context.abortSignal });
		} finally {
			timer.cancel();
		}
	}

	/** One pass: the conversations found if asked, then each read back if needed, folded and reported. */
	async #attempt(durable: Harness, config: KnownSettings, context: Context): Promise<boolean> {
		const pass = withCancel(context);
		this.#pass = pass;
		let ok = true;
		try {
			if (this.#discover) {
				this.#discover = false;
				try {
					await this.#find(durable, config, pass.context);
				} catch (error) {
					this.#discover = true;
					throw error;
				}
			}
			for (const followed of this.#followed.values()) {
				if (pass.context.abortSignal?.aborted) return false;
				try {
					if (!followed.booted) await readBack(durable, followed, pass.context);
					foldPending(followed);
					await this.#report(followed, pass.context);
				} catch (error) {
					if (pass.context.abortSignal?.aborted) return false;
					ok = false;
					this.#fail(error, context);
				}
			}
			if (ok) this.#failed = false;
			return ok;
		} catch (error) {
			if (pass.context.abortSignal?.aborted) return false;
			this.#fail(error, context);
			return false;
		} finally {
			this.#pass = undefined;
			pass.cancel();
		}
	}

	/** The conversations to follow now: the main one and each subagent not archived; the others let go, their turns dropped. */
	async #find(durable: Harness, config: KnownSettings, context: Context): Promise<void> {
		const found = new Map<ConversationId, ConversationRecord>();
		let cursor: Cursor | undefined;
		do {
			const page = await durable.commit((tx) => tx.scanConversations({}, 200, cursor), context);
			for (const record of page.items) {
				const key = conversationKey(record.id);
				const choice = config.conversations.get(key);
				if (key === config.main || (choice?.name !== undefined && choice.archived !== true))
					found.set(record.id, record);
			}
			cursor = page.next;
		} while (cursor !== undefined);
		// A conversation no longer followed (a subagent archived, another conversation made main) keeps no turns on the
		// server: a restored one is found again and read back.
		for (const [id, { record }] of [...this.#followed]) {
			if (found.has(id)) continue;
			this.#followed.delete(id);
			await this.#feed.report(
				{ conversation: conversationKey(record.id), began: 0, owner: "", keep: [], turns: [] },
				context,
			);
		}
		for (const [id, record] of found) {
			if (this.#followed.has(id)) continue;
			const max = conversationKey(id) === config.main ? PANE_TURNS : SUBAGENT_TURNS;
			// Followed from here on: what is committed before its read back ends is read, what comes after is recorded.
			this.#followed.set(id, {
				record,
				kept: { turns: [], through: 0, max },
				began: 0,
				booted: false,
				pending: [],
				changed: null,
			});
		}
	}

	/** Sends what changed of `followed`; a report that didn't arrive is sent again with the next. */
	async #report(followed: Followed, context: Context): Promise<void> {
		const { changed, kept, record } = followed;
		if (changed !== null && changed.size === 0) return;
		followed.changed = new Set();
		const keep = kept.turns.map((turn) => turn.turn);
		try {
			await this.#feed.report(
				{
					conversation: conversationKey(record.id),
					began: followed.began,
					owner: record.owner === undefined ? "" : conversationKey(record.owner.conversationId),
					keep,
					turns: kept.turns.filter((turn) => changed === null || changed.has(turn.turn)),
				},
				context,
			);
		} catch (error) {
			// Whether it applied is unknown: everything again.
			followed.changed = null;
			throw error;
		}
	}

	/** Reports a failure once until a pass works again; never with words of a transcript. */
	#fail(error: unknown, context: Context): void {
		if (this.#failed) return;
		this.#failed = true;
		reportError(
			"graph: a session's turns could not be reported",
			new Error(isChordError(error) ? error.code : "pass failed"),
			context,
		);
	}
}

/** Folds `followed`'s recorded entries into its turns and notes which changed. */
function foldPending(followed: Followed): void {
	const entries = followed.pending;
	followed.pending = [];
	for (const entry of entries)
		for (const turn of fold(followed.kept, entry.id, factsOf(entry, said))) followed.changed?.add(turn);
}

/**
 * Reads `followed`'s newest entries back, newest first, until the turns it keeps are whole or its budget is read, and
 * folds them from nothing: everything it keeps is to report.
 */
async function readBack(durable: Harness, followed: Followed, context: Context): Promise<void> {
	const { record } = followed;
	const transcript = await durable.conversation(record.id, context);
	if (transcript === undefined) return;
	const { max } = followed.kept;
	const budget = max === SUBAGENT_TURNS ? SUBAGENT_BACK : MAIN_BACK;
	// A fork's entries start after the entry it inherited its history through.
	const first = ((record.parent?.at ?? 0) + 1) as EntryId;
	const read: EntryRecord[] = [];
	let starts = 0;
	let before: EntryId | undefined;
	while (read.length < budget && starts < max) {
		context.abortSignal?.throwIfAborted();
		const page = await transcript.entries(
			{
				minEntryId: first,
				...(before === undefined ? {} : { maxEntryId: (before - 1) as EntryId }),
				order: "descending",
			},
			READ_SIZE,
			undefined,
			context,
		);
		for (const entry of page.items) {
			if (starts >= max) break;
			read.push(entry);
			const input = said(entry);
			if (input !== undefined && input.author !== "subagent") starts++;
		}
		const last = page.items.at(-1);
		if (last === undefined || page.items.length < READ_SIZE || last.id <= first) break;
		before = last.id;
	}
	if (followed.began === 0) {
		const oldest = await transcript.entries({ minEntryId: first, order: "ascending" }, 1, undefined, context);
		followed.began = timeOf(oldest.items[0]);
	}
	const kept: Kept = { turns: [], through: 0, max };
	for (const entry of read.reverse()) fold(kept, entry.id, factsOf(entry, said));
	followed.kept = kept;
	followed.booted = true;
	followed.changed = null;
}

/** An entry's first message's time; 0 for none. */
function timeOf(entry: EntryRecord | undefined): number {
	return (entry?.model?.[0] as { readonly timestamp?: number } | undefined)?.timestamp ?? 0;
}

/** An input's sender and words, for an entry the harness placed as one (its own input, or a plugin's drawn one). */
function said(entry: EntryLike): { readonly author: Sender; readonly name: string; readonly text: string } | undefined {
	const author = inputAuthor(entry as EntryRecord);
	if (author === undefined) return undefined;
	const content = (entry.model?.[0] as { readonly content?: unknown } | undefined)?.content;
	const parts: readonly { readonly type?: string; readonly text?: string }[] =
		typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
	// By position, as Pi's transcript reads it: the sender block first, the mentions' expansions last.
	const words = (typeof content === "string" ? parts : saidParts(parts, entry as EntryRecord))
		.flatMap((part) => (part.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("\n");
	return { author: author.kind, name: author.name, text: words };
}
