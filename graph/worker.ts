// In a session's worker, while it is open anyway: folds each conversation's committed entries into turns (turns.ts) and
// reports the turns that changed to the server (`GraphFeed`), which keeps them for the page. Pi's own search plugin
// indexes transcripts the same way.
//
// At its start it asks the server what it kept of the conversations it follows (the main one and each subagent not
// archived; what is kept of any other is dropped there) and goes on from that: of each it reads only the entries
// after the newest one folded, and of a subagent whose turn is over nothing until its next commit. With nothing kept,
// or too much missed, it reads the newest entries back, a few pages at most. After that it reads nothing: Durable
// hands every commit's entries to its observer, which only records them. One report per conversation and round of
// commits, never from a timer. It keeps no worker open: a worker that stops before a report went out goes on from
// what the server has at its next start. Nothing here is the agent's work: a failure is reported once and waits for
// the next commit.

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
import { FOLLOWED_MAX, GraphFeed, PANE_TURNS, SUBAGENT_TURNS } from "./own.ts";
import { graphPlugin } from "./plugin.ts";
import { type EntryLike, factsOf, fold, type Kept, type Sender, TEXT_MAX } from "./turns.ts";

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
			// While the feed is away nothing is recorded; back, each conversation is caught up from Durable.
			reporter.lost(call.value.kind === "live");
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
	/**
	 * Whether its turns are current with Durable: until then its commits are not recorded (the catch-up reads them),
	 * but while a catch-up reads (`reading`), which then folds what came meanwhile.
	 */
	booted: boolean;
	reading: boolean;
	/** A subagent at rest whose kept turn is over: not caught up until its next commit says it works again. */
	dormant: boolean;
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
					if (followed.booted || followed.reading) {
						if (followed.pending.length < PENDING_MAX) followed.pending.push(change.value);
						else {
							// Too much to hold: read back instead.
							followed.pending = [];
							followed.booted = false;
						}
					} else followed.dormant = false;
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

	/** The feed went (`live` false) or is back: what was recorded is let go, and each conversation caught up again. */
	lost(live: boolean): void {
		this.interrupt();
		for (const followed of this.#followed.values()) {
			followed.booted = false;
			followed.pending = [];
		}
		if (live) this.#wake.resolve();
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
					if (!followed.booted) {
						if (followed.dormant) continue;
						await catchUp(durable, followed, pass.context);
					}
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

	/**
	 * The conversations to follow now: the main one and each subagent not archived. The server is told the set, drops
	 * what it kept of any other, and answers what it kept of these: a conversation newly followed goes on from that.
	 */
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
		// Past the feed's bound the main conversation and the newest subagents are followed: ids only grow.
		const ids = [...found.keys()]
			.sort(
				(a, b) => Number(conversationKey(b) === config.main) - Number(conversationKey(a) === config.main) || b - a,
			)
			.slice(0, FOLLOWED_MAX);
		const fresh = ids.filter((id) => !this.#followed.has(id)).map(conversationKey);
		const resumed = new Map(
			(await this.#feed.resume({ conversations: ids.map(conversationKey), want: fresh }, context)).map((each) => [
				each.conversation,
				each,
			]),
		);
		const follow = new Set(ids);
		for (const id of [...this.#followed.keys()]) if (!follow.has(id)) this.#followed.delete(id);
		for (const id of ids) {
			const record = found.get(id);
			if (record === undefined || this.#followed.has(id)) continue;
			const key = conversationKey(id);
			const main = key === config.main;
			const max = main ? PANE_TURNS : SUBAGENT_TURNS;
			const from = resumed.get(key);
			const turns = from?.turns.slice(-max) ?? [];
			this.#followed.set(id, {
				record,
				kept: { turns, through: from?.through ?? 0, max },
				began: from?.began ?? 0,
				booted: false,
				reading: false,
				dormant: !main && from !== undefined && turns.length > 0 && turns.at(-1)?.outcome !== null,
				pending: [],
				// What the server answered it has; with nothing kept, everything is to report.
				changed: from === undefined ? null : new Set(),
			});
		}
	}

	/** Sends what changed of `followed`; a report that didn't arrive is sent again with the next. */
	async #report(followed: Followed, context: Context): Promise<void> {
		const { changed, kept, record } = followed;
		// Nothing changed and nothing new folded: nothing to say. Entries that changed no turn (the prompt changing) are
		// told with the next change; until then a start reads them again, a few at most.
		if (changed !== null && changed.size === 0) return;
		followed.changed = new Set();
		const keep = kept.turns.map((turn) => turn.turn);
		try {
			await this.#feed.report(
				{
					conversation: conversationKey(record.id),
					began: followed.began,
					owner: record.owner === undefined ? "" : conversationKey(record.owner.conversationId),
					through: kept.through,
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

/**
 * Folds `followed`'s recorded entries into its turns and notes which changed. A fold that throws leaves turns nobody
 * can trust: they are let go and read back.
 */
function foldPending(followed: Followed): void {
	const entries = followed.pending;
	followed.pending = [];
	// A conversation followed before its first entry learns here when it began: told with all it keeps.
	if (followed.began === 0 && entries.length > 0) {
		followed.began = timeOf(entries[0]);
		if (followed.began !== 0) followed.changed = null;
	}
	try {
		for (const entry of entries)
			for (const turn of fold(followed.kept, entry.id, factsOf(entry, said))) followed.changed?.add(turn);
	} catch (error) {
		followed.booted = false;
		followed.kept = { turns: [], through: 0, max: followed.kept.max };
		throw error;
	}
}

/**
 * Makes `followed`'s turns current with Durable. With turns to go on from (the server's, or its own from before the
 * feed went): nothing when its newest entry is the one folded last, else the entries after that one, a budget's worth
 * at most. With none, with more missed than the budget, or with a newest entry older than the one folded (Durable
 * came back from an older commit than the server's), its newest entries read back from nothing.
 */
async function catchUp(durable: Harness, followed: Followed, context: Context): Promise<void> {
	const { record } = followed;
	const transcript = await durable.conversation(record.id, context);
	if (transcript === undefined) return;
	followed.reading = true;
	try {
		const { max, through } = followed.kept;
		const budget = max === SUBAGENT_TURNS ? SUBAGENT_BACK : MAIN_BACK;
		// A fork's entries start after the entry it inherited its history through.
		const first = ((record.parent?.at ?? 0) + 1) as EntryId;
		const newest = (await transcript.entries({ minEntryId: first, order: "descending" }, 1, undefined, context))
			.items[0]?.id;
		if (through > 0 && newest !== undefined && newest >= through) {
			if (newest > through && !(await readOn(transcript, followed, budget, context)))
				await readBack(transcript, followed, first, budget, context);
		} else await readBack(transcript, followed, first, budget, context);
		if (followed.began === 0) {
			const oldest = await transcript.entries({ minEntryId: first, order: "ascending" }, 1, undefined, context);
			followed.began = timeOf(oldest.items[0]);
			// The server keeps it with the turns: told with them.
			if (followed.began !== 0) followed.changed = null;
		}
		followed.booted = true;
	} finally {
		followed.reading = false;
	}
}

/** A conversation's transcript, as far as it is read here. */
type Transcript = NonNullable<Awaited<ReturnType<Harness["conversation"]>>>;

/** Folds the entries after the newest one folded, oldest first; false, nothing folded, when they are more than `budget`. */
async function readOn(transcript: Transcript, followed: Followed, budget: number, context: Context): Promise<boolean> {
	const read: EntryRecord[] = [];
	let after = followed.kept.through;
	for (;;) {
		context.abortSignal?.throwIfAborted();
		const page = await transcript.entries(
			{ minEntryId: (after + 1) as EntryId, order: "ascending" },
			READ_SIZE,
			undefined,
			context,
		);
		read.push(...page.items);
		const last = page.items.at(-1);
		if (last === undefined || page.items.length < READ_SIZE) break;
		if (read.length >= budget) return false;
		after = last.id;
	}
	for (const entry of read)
		for (const turn of fold(followed.kept, entry.id, factsOf(entry, said))) followed.changed?.add(turn);
	return true;
}

/**
 * Reads `followed`'s newest entries back, newest first, until the turns it keeps are whole or `budget` is read, and
 * folds them from nothing: everything it keeps is to report.
 */
async function readBack(
	transcript: Transcript,
	followed: Followed,
	first: EntryId,
	budget: number,
	context: Context,
): Promise<void> {
	const { max } = followed.kept;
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
	const kept: Kept = { turns: [], through: 0, max };
	for (const entry of read.reverse()) fold(kept, entry.id, factsOf(entry, said));
	followed.kept = kept;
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
	// Only its start is kept: a pasted file is not joined whole to keep a line of it.
	const words = (typeof content === "string" ? parts : saidParts(parts, entry as EntryRecord))
		.flatMap((part) =>
			part.type === "text" && typeof part.text === "string" ? [part.text.slice(0, TEXT_MAX + 1)] : [],
		)
		.slice(0, 8)
		.join("\n");
	return { author: author.kind, name: author.name, text: words };
}
