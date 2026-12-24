// What the strip says: the subagents' counts and the repository's facts as the parts to draw, in words.

/** How many subagents are in each group. */
export type Counts = { readonly running: number; readonly failed: number; readonly done: number };

/** What the strip reads of a repository's stack (Pi's `Stack`, the fields used). */
export type StackFacts = {
	readonly base: { readonly name: string } | null;
	readonly revisions: readonly { readonly kind: string }[];
	readonly cut: boolean;
};

/** What the strip reads of the working copy's changed files (Pi's `ChangedFiles`, the fields used). */
export type FilesFacts = {
	readonly files: readonly unknown[];
	readonly folders: readonly { readonly files: number }[];
	readonly cut: boolean;
};

/** A repository's facts: its uncommitted files and its commits since the base (`base`: its name; null: none found). */
export type Git = {
	readonly uncommitted: number;
	readonly uncommittedCut: boolean;
	readonly ahead: number;
	readonly aheadCut: boolean;
	readonly base: string | null;
};

/** One part of the strip. */
export type Part = {
	readonly key: "subagents" | "failed" | "uncommitted" | "ahead";
	readonly text: string;
	readonly tone: "normal" | "muted" | "negative";
};

/**
 * The subagents `rows` by group, as Pi's own bar groups them: failed; running (busy, or idle with no activity yet,
 * `noTime`: starting); done.
 */
export function countsOf(
	rows: readonly { readonly run: { readonly kind: string }; readonly lastActivityAt: number }[],
	noTime: number,
): Counts {
	let running = 0;
	let failed = 0;
	let done = 0;
	for (const { run, lastActivityAt } of rows) {
		if (run.kind === "failed") failed++;
		else if (run.kind === "busy" || (run.kind === "idle" && lastActivityAt === noTime)) running++;
		else done++;
	}
	return { running, failed, done };
}

/** The facts of `stack` and its working copy's `files` (null: clean, none asked); no repository: null. */
export function gitOf(stack: StackFacts | null, files: FilesFacts | null): Git | null {
	if (stack === null) return null;
	const uncommitted =
		files === null ? 0 : files.files.length + files.folders.reduce((sum, folder) => sum + folder.files, 0);
	return {
		uncommitted,
		uncommittedCut: files?.cut ?? false,
		ahead: stack.revisions.filter(({ kind }) => kind === "commit").length,
		aheadCut: stack.cut,
		base: stack.base?.name ?? null,
	};
}

const count = (n: number, cut: boolean) => `${n}${cut ? "+" : ""}`;

/** The parts to draw, in order; none: no line. */
export function partsOf(counts: Counts, git: Git | null): readonly Part[] {
	const parts: Part[] = [];
	const all = counts.running + counts.failed + counts.done;
	if (counts.running > 0) {
		const noun = counts.running === 1 ? "subagent" : "subagents";
		parts.push({ key: "subagents", text: `${counts.running} ${noun} working`, tone: "normal" });
	} else if (all > 0) {
		parts.push({ key: "subagents", text: `${all} ${all === 1 ? "subagent" : "subagents"}`, tone: "muted" });
	}
	if (counts.failed > 0) parts.push({ key: "failed", text: `${counts.failed} failed`, tone: "negative" });
	if (git === null) return parts;
	if (git.uncommitted > 0)
		parts.push({
			key: "uncommitted",
			text: `${count(git.uncommitted, git.uncommittedCut)} uncommitted`,
			tone: "normal",
		});
	if (git.ahead > 0 && git.base !== null)
		parts.push({ key: "ahead", text: `${count(git.ahead, git.aheadCut)} ahead of ${git.base}`, tone: "normal" });
	return parts;
}

/** How long after a read the window's focus asks for no other: switching windows back and forth reads once. */
export const FOCUS_REST_MS = 5000;

/** Whether the window's focus at `now` asks for a read, the last one asked at `last` (null: none yet). */
export const dueOnFocus = (last: number | null, now: number) => last === null || now - last >= FOCUS_REST_MS;
