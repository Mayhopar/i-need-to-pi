# Two areas into one: plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The owner approved the design and asked to
> run with it: native execution, one review of the branch at the end.

**Goal:** dragging the line between two side-by-side areas of a session to an edge merges them into tabs.

**Architecture:** `merge.ts` holds the rules as pure functions over Pi's pane tree; `merge.tsx` wraps Pi's `PaneLayout`,
follows the divider's drag and hands the host the edits; `apps.ts`, `areas.ts`, `area.tsx` and `bar.tsx` learn which
views share the chat's group, so the top right button can pull them apart.

**Spec:** `docs/superpowers/specs/2026-12-26-merge-areas-design.md`

## Global constraints

- `@earendil-works/pi-roam` ^1.10.0; no new dependency; `merge.ts` imports types only (`node --test framelift/test/`).
- 200 px; Pi's drag starts at 6 px. Tabs, Biome's 120 columns, the repo's comment style.
- `package.json` is another session's work in progress: not touched here.

## Review focus

- A side already narrow, made wider: stays a side (`squeezed`, task 1).
- The chat has the focus and goes to a background tab: the side that stays still shows its own (task 2, e2e).
- An app opened by Back or a link, not by a press: same rule as a press (task 2, effects after Pi's own).
- The chat out of sight as a tab: the bar still reaches the area (task 3; the link moves out of the composer).
- Escape while the side is faded: no merge (task 2, e2e).

### Task 1: the rules — `framelift/merge.ts`, `framelift/test/merge.test.ts`

- `squeezed(first: number, second: number, moved: number): "first" | "second" | undefined`
- `mergeOf(tree, edit: ResizeEdit, side): { edits: readonly PaneEdit[]; shows: PaneId | undefined; went: readonly PaneId[] } | undefined`
- `openedOf(before, now, focused): readonly PaneEdit[]` (join while merged; beside while the chat was alone)
- `apartOf(tree): readonly PaneEdit[]`

### Task 2: the wrapper — `framelift/merge.tsx`, `framelift/web.tsx`, `framelift/frame.css`, `framelift/e2e/merge.e2e.ts`

- `withMerge(BuiltIn: ComponentType<PaneLayoutProps>): ComponentType<PaneLayoutProps>`; `pullApart(area: object): void`
- Cells marked `data-frame-merge="goes" | "stays"` while a release would merge.

### Task 3: the top right button — `framelift/apps.ts`, `areas.ts`, `area.tsx`, `bar.tsx` and their tests

- `Link.merged: readonly string[]`; `Area.merged: number`; `panelDoes` answers `"apart"`; the wrapper draws `AreaLink`.

### Task 4: words — `framelift/README.md`, `framelift/CHANGELOG.md`, `framelift/plugin.json` (0.17.0)
