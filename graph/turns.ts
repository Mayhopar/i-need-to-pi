// A conversation's entries folded into turns: the prompt that started each, the tool calls made in it and how it ended.
// The worker folds each committed entry as it comes (worker.ts) and the server keeps the result (server.ts), so the
// page never reads a transcript. Pure and free of Pi's imports: the worker hands in what only Pi's helpers know (an
// input's sender and words).

/** One tool call of a turn: its tool, its arguments in one line, when it ran, and the start of what went in and out. */
export type Step = {
	/** The call's id, as the model gave it. */
	readonly id: string;
	readonly tool: string;
	readonly summary: string | null;
	startedAt: number;
	/** When its result came; null: none yet. */
	endedAt: number | null;
	failed: boolean;
	readonly input: string | null;
	output: string | null;
	/** How many calls it made itself (a code mode script's). */
	nested: number;
};

/** One turn: an input and the work it started, up to the next input. */
export type Turn = {
	/** Its first entry's id. */
	readonly turn: number;
	/** What its sender said; null: it began before what was read, or with a subagent's report. */
	readonly prompt: string | null;
	/** Who sent it when no person did: a subagent's or a plugin's name. */
	readonly from: string | null;
	readonly startedAt: number;
	/** Its newest entry's time. */
	endedAt: number;
	/** Its newest calls, oldest first, `STEPS_MAX` at most. */
	steps: Step[];
	/** How many older calls were dropped. */
	dropped: number;
	/** The start of the model's newest words. */
	reply: string | null;
	/** How it ended: with an answer, a failure or a Stop; null: not yet. */
	outcome: "answered" | "failed" | "stopped" | null;
	/** A failure's words. */
	error: string | null;
};

/** What the worker keeps of one conversation: its newest `max` turns, oldest first, and the newest entry folded. */
export type Kept = { turns: Turn[]; through: number; readonly max: number };

/** Who sent an input, as far as a turn cares. */
export type Sender = "person" | "agent" | "subagent" | "conversation" | "plugin";

/** What an entry says, as far as a turn cares. */
export type Fact =
	| {
			readonly kind: "input";
			readonly entry: number;
			readonly at: number;
			readonly author: Sender;
			readonly name: string;
			readonly text: string;
	  }
	/** A user message no sender placed (a hook going on). */
	| { readonly kind: "continue"; readonly entry: number; readonly at: number }
	/** A model's answer: its tool calls, its words and how it stopped. `at`: when it was whole. */
	| {
			readonly kind: "calls";
			readonly entry: number;
			readonly at: number;
			readonly calls: readonly { readonly id: string; readonly tool: string; readonly args: unknown }[];
			readonly text: string;
			readonly stop: string;
			readonly error: string | null;
	  }
	| {
			readonly kind: "result";
			readonly entry: number;
			readonly at: number;
			readonly call: string;
			readonly failed: boolean;
			readonly text: string;
			readonly nested: number;
			readonly durationMs: number | null;
	  };

/** How many calls a turn keeps. */
export const STEPS_MAX = 40;
/** How many characters of a prompt, a reply, an input or an output are kept. */
export const TEXT_MAX = 300;
/** How many characters of a call's one-line summary are kept. */
export const SUMMARY_MAX = 80;
/** How many characters of a call's id, a tool's name and a sender's name are kept (own.ts's bounds are above them). */
const NAME_MAX = 200;

/** `text` trimmed, at most `max` characters, an ellipsis ending a cut one; nothing for nothing. */
export function clip(text: string, max: number): string | null {
	const flat = text.trim();
	if (flat === "") return null;
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** The argument fields that say best what a call does, in order. */
const TELLING = ["command", "path", "file_path", "filePath", "pattern", "query", "url", "name", "description", "code"];

/** A call's arguments in one line: its most telling text, else its first one. */
export function summaryOf(args: unknown): string | null {
	// Cut first: a file's whole content is not searched for spaces to keep 80 characters.
	const line = (text: string) => clip(text.slice(0, SUMMARY_MAX * 4).replace(/\s+/g, " "), SUMMARY_MAX);
	if (typeof args === "string") return line(args);
	if (typeof args !== "object" || args === null) return null;
	const fields = args as Record<string, unknown>;
	for (const key of TELLING) if (typeof fields[key] === "string") return line(fields[key]);
	for (const value of Object.values(fields)) if (typeof value === "string") return line(value);
	return null;
}

/**
 * A call's arguments as kept text. Long texts in them are cut before they are written out: an edit's whole file is
 * never made a string twice to keep its first line.
 */
function inputOf(args: unknown): string | null {
	if (typeof args === "string") return clip(args.slice(0, TEXT_MAX + 1), TEXT_MAX);
	try {
		const cut = (_key: string, value: unknown) =>
			typeof value === "string" && value.length > TEXT_MAX ? `${value.slice(0, TEXT_MAX)}…` : value;
		return clip(JSON.stringify(args, cut, 1) ?? "", TEXT_MAX);
	} catch {
		return null;
	}
}

/**
 * Folds entry `entry`'s `facts` into `kept` and answers the turns they changed (a dropped one too: its id is no longer
 * among `kept.turns`). An entry at or before `kept.through` was folded already and changes nothing.
 */
export function fold(kept: Kept, entry: number, facts: readonly Fact[]): readonly number[] {
	if (entry <= kept.through) return [];
	kept.through = entry;
	return facts.flatMap((fact) => foldFact(kept, fact));
}

/** Folds one fact (see `fold`). */
function foldFact(kept: Kept, fact: Fact): readonly number[] {
	const changed: number[] = [];
	const open = (prompt: string | null, from: string | null): Turn => {
		const turn: Turn = {
			turn: fact.entry,
			prompt,
			from,
			startedAt: fact.at,
			endedAt: fact.at,
			steps: [],
			dropped: 0,
			reply: null,
			outcome: null,
			error: null,
		};
		kept.turns.push(turn);
		while (kept.turns.length > kept.max) {
			const dropped = kept.turns.shift();
			if (dropped !== undefined) changed.push(dropped.turn);
		}
		return turn;
	};
	let turn = kept.turns.at(-1);
	switch (fact.kind) {
		case "input": {
			// A subagent's report goes on in the turn it arrives in: the work it starts belongs to that prompt.
			const name = fact.name.slice(0, NAME_MAX);
			if (fact.author === "subagent") turn ??= open(null, name);
			else turn = open(clip(fact.text, TEXT_MAX), fact.author === "person" ? null : name);
			turn.outcome = null;
			break;
		}
		case "continue": {
			turn ??= open(null, null);
			turn.outcome = null;
			break;
		}
		case "calls": {
			turn ??= open(null, null);
			for (const call of fact.calls) {
				turn.steps.push({
					id: call.id.slice(0, NAME_MAX),
					tool: call.tool.slice(0, NAME_MAX),
					summary: summaryOf(call.args),
					startedAt: fact.at,
					endedAt: null,
					failed: false,
					input: inputOf(call.args),
					output: null,
					nested: 0,
				});
			}
			const over = turn.steps.length - STEPS_MAX;
			if (over > 0) {
				turn.steps = turn.steps.slice(over);
				turn.dropped += over;
			}
			turn.reply = clip(fact.text, TEXT_MAX) ?? turn.reply;
			turn.error = fact.error === null ? null : clip(fact.error, TEXT_MAX);
			// A Stop or a failure ends the turn whatever the model was asking for; else its calls keep it open.
			turn.outcome =
				fact.stop === "aborted"
					? "stopped"
					: fact.stop === "error"
						? "failed"
						: fact.calls.length > 0
							? null
							: "answered";
			break;
		}
		case "result": {
			// Its call is in the newest turn, or in the one before when an input came between the two.
			const call = fact.call.slice(0, NAME_MAX);
			const home = kept.turns.findLast((each) => each.steps.some((step) => step.id === call));
			const step = home?.steps.find((each) => each.id === call);
			if (home === undefined || step === undefined) return changed;
			step.endedAt = fact.at;
			if (fact.durationMs !== null) step.startedAt = fact.at - fact.durationMs;
			step.failed = fact.failed;
			step.output = clip(fact.text, TEXT_MAX);
			step.nested = fact.nested;
			turn = home;
			break;
		}
	}
	turn.endedAt = Math.max(turn.endedAt, fact.at);
	changed.push(turn.turn);
	return changed;
}

/** An entry as Durable stores it, as far as it is read here. */
export type EntryLike = { readonly id: number; readonly kind: string; readonly model?: readonly unknown[] | undefined };

/** A model message of an entry, read by its shape (pi-ai's `Message`). */
type MessageLike = {
	readonly role?: string;
	readonly timestamp?: number;
	readonly durationMs?: number;
	readonly content?: unknown;
	readonly stopReason?: string;
	readonly errorMessage?: string;
	readonly toolCallId?: string;
	readonly isError?: boolean;
	readonly nestedCalls?: { readonly calls?: readonly unknown[] };
	readonly details?: { readonly calls?: readonly unknown[] };
};

/** A content part of a model message, read by its shape. */
type PartLike = {
	readonly type?: string;
	readonly text?: string;
	readonly id?: string;
	readonly name?: string;
	readonly arguments?: unknown;
};

/** A message's content as parts. */
function partsOf(content: unknown): readonly PartLike[] {
	if (typeof content === "string") return [{ type: "text", text: content }];
	return Array.isArray(content) ? (content as readonly PartLike[]) : [];
}

/** The start of the parts' words, joined: as much as is kept (`TEXT_MAX`, and one more so a cut shows), no more. */
function wordsOf(parts: readonly PartLike[]): string {
	let words = "";
	for (const part of parts) {
		if (part.type !== "text" || typeof part.text !== "string") continue;
		words += (words === "" ? "" : "\n") + part.text.slice(0, TEXT_MAX + 1 - words.length);
		if (words.length > TEXT_MAX) break;
	}
	return words;
}

/**
 * What `entry` says (see `Fact`): none for an entry a turn doesn't care about (the prompt changing, a compaction).
 * `said` answers an input's sender and words for an entry the harness placed as one, else nothing.
 */
export function factsOf(
	entry: EntryLike,
	said: (entry: EntryLike) => { readonly author: Sender; readonly name: string; readonly text: string } | undefined,
): readonly Fact[] {
	const messages = (entry.model ?? []) as readonly MessageLike[];
	const input = said(entry);
	if (input !== undefined) return [{ kind: "input", entry: entry.id, at: messages[0]?.timestamp ?? 0, ...input }];
	const facts: Fact[] = [];
	for (const message of messages) {
		const at = message.timestamp ?? 0;
		const parts = partsOf(message.content);
		if (message.role === "user") {
			if (entry.kind === "pi.user") facts.push({ kind: "continue", entry: entry.id, at });
		} else if (message.role === "assistant") {
			facts.push({
				kind: "calls",
				entry: entry.id,
				at: at + (message.durationMs ?? 0),
				calls: parts.flatMap((part) =>
					part.type === "toolCall" && typeof part.id === "string"
						? [{ id: part.id, tool: part.name ?? "tool", args: part.arguments }]
						: [],
				),
				text: wordsOf(parts),
				stop: message.stopReason ?? "stop",
				error: message.errorMessage ?? null,
			});
		} else if (message.role === "toolResult" && typeof message.toolCallId === "string") {
			facts.push({
				kind: "result",
				entry: entry.id,
				at,
				call: message.toolCallId,
				failed: message.isError === true,
				text: wordsOf(parts),
				nested: (message.nestedCalls?.calls ?? message.details?.calls ?? []).length,
				durationMs: message.durationMs ?? null,
			});
		}
	}
	return facts;
}
