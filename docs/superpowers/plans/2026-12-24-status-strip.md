# Status Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fourth plugin in this bundle, Status, that draws one line above a session's input: subagents working, uncommitted files, commits ahead of the default branch.

**Architecture:** The plugin replaces Pi Roam's `SubagentsBar` component token (`replaces: true`), the only place above the composer. Pure functions turn subagent rows and a `pi.vcs` stack into the parts to show; one React component draws them and opens Pi's panes. No server or worker code.

**Tech Stack:** TypeScript, React, Pi Roam plugin API 1.10 (`@earendil-works/pi-roam/v1/...`), Elanor components (`@earendil-works/elanor-react`), CSS modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-24-status-strip-design.md`

## Global Constraints

- Pi Roam `^1.10.0`; no new dependencies.
- Folder `status/`, plugin name `local.status`, title `Status`, version `0.1.0`, `requires: ["pi.coding", "pi.subagents", "pi.vcs"]`.
- Colors and sizes from Pi's design tokens only (the ones `facelift/facelift.css` overrides); no hex values. No card, border or background around the line. Text at the composer footer's size.
- Icons are Lucide paths drawn as `framelift/icons.tsx` draws them: 24 grid, `fill: none`, `stroke: currentColor`, width 1.5, round caps and joins.
- Reading git never wakes the session's worker and never runs on a timer.
- A token of another plugin is named locally, not imported from that plugin's contract, as `limits/web.tsx` does for `CodingRailSections` (Pi Roam 1.10.0 refuses contract imports under a differently cased path): `plugin("pi.subagents").component<{ readonly session: SessionId }>("bar")`. Types may be imported with `import type`.
- Tabs, Biome (`biome.json`), comments in the style of `limits/`.
- Exact words: `N subagent working` / `N subagents working`, `N subagent` / `N subagents`, `N failed`, `N uncommitted`, `N ahead of <base>`; a cut count is written `N+`.

## Review Focus

1. A session whose folder is in no repository, or has no location chosen: the subagents part alone, no error text.
2. A branch with no base found (`stack.base === null`) or on the default branch itself: no "ahead" part.
3. More than 3000 changed files or 200 commits (`cut`): `3000+ uncommitted`, `200+ ahead of main`, never a wrong exact number.
4. A subagent that ends and starts again within 1.5 s: the line keeps the working look, no flicker.
5. A reader with no Archive grant, or a host with no conversation opener or no side area: the parts still show; what cannot be opened is plain text, not a dead button.

---

### Task 1: The parts and their words

**Files:**
- Create: `status/parts.ts`
- Test: `status/test/parts.test.ts`

**Interfaces:**
- Produces:

```ts
export type Counts = { readonly running: number; readonly failed: number; readonly done: number };
export type Git = {
	readonly uncommitted: number;
	readonly uncommittedCut: boolean;
	readonly ahead: number;
	readonly aheadCut: boolean;
	/** The base branch's name; null: none found. */
	readonly base: string | null;
};
export type Part = {
	readonly key: "subagents" | "failed" | "uncommitted" | "ahead";
	readonly text: string;
	readonly tone: "normal" | "muted" | "negative";
};
/** How a subagent's run groups, as Pi's own bar does (`plugins/subagents/agents.ts`, `groupOf`). */
export function countsOf(rows: readonly { readonly run: { readonly kind: string }; readonly lastActivityAt: number }[], noTime: number): Counts;
/** The facts of a stack and its working copy's files; null stack: null. */
export function gitOf(stack: Stack | null, files: ChangedFiles | null): Git | null;
/** The parts to draw, in order; none: draw no line. */
export function partsOf(counts: Counts, git: Git | null): readonly Part[];
```

`Stack` and `ChangedFiles` are `import type` from Pi Roam's `plugins/vcs/contract.ts` types (find the public path the bundle's `tsconfig` resolves; if none, declare the few fields used: `base`, `revisions[].kind`, `cut`, `files.length`, `folders[].files`, `cut`).

- [ ] **Step 1: Write the failing tests** in `status/test/parts.test.ts` (`node:test`, `node:assert/strict`, as `limits/test/usage.test.ts`):

```ts
const none = { running: 0, failed: 0, done: 0 };
it("says nothing with nothing to say", () => assert.deepEqual(partsOf(none, null), []));
it("counts working subagents and failures", () =>
	assert.deepEqual(partsOf({ running: 3, failed: 1, done: 2 }, null), [
		{ key: "subagents", text: "3 subagents working", tone: "normal" },
		{ key: "failed", text: "1 failed", tone: "negative" },
	]));
it("counts every subagent at rest, muted", () =>
	assert.deepEqual(partsOf({ running: 0, failed: 0, done: 1 }, null), [{ key: "subagents", text: "1 subagent", tone: "muted" }]));
it("says one working in the singular", () =>
	assert.equal(partsOf({ running: 1, failed: 0, done: 0 }, null)[0]?.text, "1 subagent working"));
it("shows git parts only above zero", () => {
	const git = { uncommitted: 12, uncommittedCut: false, ahead: 0, aheadCut: false, base: "main" };
	assert.deepEqual(partsOf(none, git), [{ key: "uncommitted", text: "12 uncommitted", tone: "normal" }]);
});
it("names the base and marks cut counts", () => {
	const git = { uncommitted: 3000, uncommittedCut: true, ahead: 200, aheadCut: true, base: "main" };
	assert.deepEqual(partsOf(none, git).map((part) => part.text), ["3000+ uncommitted", "200+ ahead of main"]);
});
it("shows no ahead part without a base", () =>
	assert.deepEqual(partsOf(none, { uncommitted: 0, uncommittedCut: false, ahead: 4, aheadCut: false, base: null }), []));
it("reads a stack", () =>
	assert.deepEqual(
		gitOf(
			{ base: { name: "main", revision: "a" }, cut: false, revisions: [{ kind: "working" }, { kind: "commit" }, { kind: "commit" }] } as never,
			{ files: [{}, {}], folders: [{ path: "out", files: 150 }], cut: false } as never,
		),
		{ uncommitted: 152, uncommittedCut: false, ahead: 2, aheadCut: false, base: "main" },
	));
it("reads a clean stack with no files asked", () =>
	assert.equal(gitOf({ base: null, cut: false, revisions: [] } as never, null)?.uncommitted, 0));
it("reads no repository", () => assert.equal(gitOf(null, null), null));
it("groups runs as Pi does", () =>
	assert.deepEqual(
		countsOf([{ run: { kind: "busy" }, lastActivityAt: 5 }, { run: { kind: "idle" }, lastActivityAt: -1 }, { run: { kind: "idle" }, lastActivityAt: 5 }, { run: { kind: "stopped" }, lastActivityAt: 5 }, { run: { kind: "failed" }, lastActivityAt: 5 }], -1),
		{ running: 2, failed: 1, done: 2 },
	));
```

- [ ] **Step 2: Run** `node --test status/test/` — Expected: FAIL, `parts.ts` not found.
- [ ] **Step 3: Implement** `countsOf`, `gitOf`, `partsOf` in `status/parts.ts`. The words are plain English strings here (the bundle's other pure files, `limits/words.ts`, do the same).
- [ ] **Step 4: Run** `node --test status/test/` — Expected: all pass.
- [ ] **Step 5: Commit** `git add -- status/parts.ts status/test && git commit -m "feat(status): the strip's parts and words" -- status`

### Task 2: The plugin and its line

**Files:**
- Create: `status/plugin.json`, `status/plugin.ts`, `status/web.tsx`, `status/strip.tsx`, `status/list.tsx`, `status/status.module.css`, `status/icons.tsx`
- Modify: `package.json` (`chord.plugins` gains `"status"`)

**Interfaces:**
- Consumes: Task 1's `countsOf`, `gitOf`, `partsOf`, `Part`.
- Consumes from Pi Roam (read these files in the Pi Roam package before writing; they are the working examples):
  - `plugins/subagents/subagents-bar.tsx`: how the bar reads subagents (`useSessionAgent(session, ["subagents"])`), anchors its popover to the composer's width, and holds the working look `SETTLE_MS = 1500`. Copy `useSettled`'s rule.
  - `plugins/subagents/agent-list.tsx`: how a row opens (`useOpenConversation()`) and archives (`held.can.archive?.archiveAgent({ conversation, archived: true }, ctx)` through `useAction()`).
  - `plugins/vcs/changes-pane.tsx` (`ConversationChanges`, `RepositoryReview`), `plugins/vcs/load.ts`, `plugins/vcs/turns.ts`: how a page reads a stack: `useConversationLocation(session, conversation)`, `useHeld(Vcs, { session }, ["comments"])`, then `held.plain.stack({ at: location }, ctx)` and `held.plain.files({ at, range: { from, to } }, ctx)` inside an action, asked again when a turn of the conversation ends.
  - `plugins/vcs/contract.web.ts`: `ChangesPaneToken`, opened with `useSessionSide()?.open(token, undefined)`.
- Produces: `export function Strip({ session }: { readonly session: SessionId })` in `status/strip.tsx`, registered in `status/web.tsx` with `componentOf(SubagentsBar, Strip, { replaces: true })`.

- [ ] **Step 1: Scaffold.** `plugin.json` and `plugin.ts` as `limits/` has them, with the name, title, version and requires of Global Constraints and the description "What is going on around a chat, above its input: subagents working, uncommitted files, commits ahead." Add `"status"` to `chord.plugins`.
- [ ] **Step 2: `status/strip.tsx`.** `Strip` reads the subagents and the main conversation's location (the main conversation's key as Coding's session frame passes it to the transcript beside `<SubagentsBar>` in `plugins/coding/session-frame.tsx`), the stack, and, only when the stack's first revision is `working`, that revision's files (`range: { from: working, to: working }`). It asks again when a turn of the main conversation ends or any subagent's run ends, and when the window regains focus; no timer. While a newer answer loads, the last one stays. A failed or unavailable read draws no git parts and no error. It renders `partsOf(...)` in one flex row, `data-status-strip=""`, each part `data-status-part={key}` with its icon and text; returns `null` for no parts.
- [ ] **Step 3: What a press does.** `subagents` and `failed` open the list (Step 4) in a popover placed as Pi's bar places its own. `uncommitted` and `ahead` open the Changes pane. A part whose opener is missing (`useOpenConversation()` or `useSessionSide()` undefined) renders as a `span`, not a `button`.
- [ ] **Step 4: `status/list.tsx`.** `List({ session, rows, onOpen })`: the unarchived subagents, running first then newest activity first; a row shows Pi's `WorkingMark`, the name, and "failed" in the negative color for a failed one; a press calls `onOpen(row.conversation)`; an Archive icon button per row where the reader has the Archive grant. No search, no archived fold, no "Archive all".
- [ ] **Step 5: `status/icons.tsx` and `status/status.module.css`.** Two Lucide icons as small components: `file-diff` for uncommitted, `arrow-up` for ahead; the subagents part uses Pi's `WorkingMark` (running while any runs). CSS: a row with a gap of Pi's spacing token between parts, muted and negative tones from Pi's text color tokens, a pointer and an underline on hover for buttons, nothing else.
- [ ] **Step 6: `status/web.tsx`.** `defineFacet` contributing `Components` with the replacement, and `Translations` only if messages were used.
- [ ] **Step 7: Check.** Run `npx tsc --noEmit`, `npx biome check status`, `node --test status/test/` and `pi-roam plugin check` in the repo root — Expected: no errors, tests pass.
- [ ] **Step 8: See it.** In the running Pi: Plugins → Apply, reload. In a session in this repository with one edited file: the line reads `1 uncommitted`; a press opens Changes. Ask the agent to start two subagents: `2 subagents working`, then `2 subagents` muted about 1.5 s after they end; a press lists them, a row opens its tab, Archive removes it. In a session outside any repository with no subagents: no line, the input where it was. Switch Status off: Pi's own chip is back. Check both light and dark.
- [ ] **Step 9: Commit** `git add -- status package.json && git commit -m "feat(status): a line above the input for subagents and git" -- status package.json`

### Task 3: Tell people

**Files:**
- Create: `status/README.md`, `status/CHANGELOG.md`
- Modify: `README.md`, `package.json`

- [ ] **Step 1:** `status/README.md` in the shape of `limits/README.md`: what it shows, "How it works" (replaces Pi's subagents chip; reads git through Pi's version control; "ahead of main" counts commits since the branch left the default branch, not what is pushed; an update that changes that chip can need a change here), License. `status/CHANGELOG.md` with `## [0.1.0]` and one line.
- [ ] **Step 2:** Root `README.md`: "Three plugins" becomes "Four plugins", with a line `- **[Status](status/README.md)**: what's going on above the chat input`. Root `package.json`: `version` to the next minor, description gains "status".
- [ ] **Step 3: Commit** `git add -- status/README.md status/CHANGELOG.md README.md package.json && git commit -m "feat: <version>, Status above the chat input" -- status README.md package.json`. Do not push; screenshots and the push are the owner's.
