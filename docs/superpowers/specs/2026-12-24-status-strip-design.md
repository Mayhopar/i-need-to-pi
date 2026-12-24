# Status strip: design

Part 1 of 3 of moving the bb setup to Pi Roam (then Tasks, then Agent Graph). All three ship as plugins inside `i-need-to-pi`, each with its own switch.

## Intent

In bb, a line above the chat input said at a glance what was going on around the conversation: how many subagents were working, how much was uncommitted. Pi Roam shows only a subagents chip there; git state lives in the Changes pane, which has to be opened to be seen. The strip brings the glance back, in I need to Pi's look.

## What the person sees

One quiet line above the input, in every session:

```
 ◌ 3 subagents working · 1 failed     ± 12 uncommitted     ↑ 4 ahead of main
┌──────────────────────────────────────────────────────────────┐
│ Ask anything…                                                │
```

- **Subagents:** "N working" with Pi's working mark while any runs; "N subagents" at rest; "· N failed" in the negative color. A click opens the list of subagents, and a row opens that subagent's tab, as Pi's chip does today.
- **Uncommitted:** the number of changed files in the working copy. A click opens the Changes pane.
- **Ahead:** the number of commits on the branch since it left the default branch. A click opens the Changes pane.
- A part with nothing to say isn't drawn. With no parts, there is no line and the input sits where it does today.
- A session whose folder isn't a repository shows the subagents part only.

## Goals

- The three facts readable without opening anything.
- Looks like it came with Framelift: Facelift's tokens only, Framelift's thin icons, the composer footer's text size, no card or border around the line.
- Turning the plugin off gives back Pi's own subagents chip, unchanged.

## Non-goals

- No commit, push or stash buttons. The strip reports; the Changes pane and the agent act.
- No settings, no choice of parts.
- No phone layout of its own: on a phone the line wraps.

## Anti-goals

- A line that jumps: parts appearing and vanishing while an agent works must not move the input more than once per change, and a subagent that ends and restarts within a moment must not flicker (Pi's chip holds its look 1.5 s; keep that).
- A line that costs: reading git must not wake a session's worker or run on a timer faster than the Changes pane's own refresh.

## Constraints

- Pi Roam 1.10. The composer has no "above" slot (`ComposerParts` slots: controls, footer, below, suggestions, attach). The place above the input is the `SubagentsBar` component token (`/v1/web/subagents`), drawn by Coding's session frame with `{ session }`.
- Git facts come from Pi's version control plugin (`pi.vcs`, the `Vcs` remote: the stack from the base branch to the working copy, and a range's changed files). It knows commits since the default branch, not what is pushed, so the strip says "ahead of main" and not "unpushed". (My call; "unpushed" would need the plugin to run git itself.)
- The plugin requires `pi.subagents`, `pi.vcs` and `pi.coding`.

## Approaches

1. **Replace the `SubagentsBar` token (picked).** One plugin, `status`, contributes its own component with `replaces: true`. It reads the session's subagents as Pi's chip does (`useSessionAgent(session, ["subagents"])`) and the stack and working-copy files from `Vcs`. Off means Pi's chip is back. Cost: an update that changes the token can need a change here, as with Framelift.
2. **A chip in the composer's `below` slot.** No token replaced, but the facts land under the input, apart from the subagents chip, which is not what was asked for.
3. **CSS-move a `below` part above the input.** Fragile against Pi's layout; rejected.

## Left to the builder

- Whether the subagent list is Pi's own (if the built-in view can be drawn inside the replacement) or a list drawn by the plugin with the same rows and behavior.
- When git facts refresh: at least when a run of the session's agent ends and when the Changes pane would refresh; never by a fast timer.
- The icons for "uncommitted" and "ahead" from Framelift's set (Lucide).
- Tests for the pure parts (which parts show for which counts, the words), in the style of `limits/test`.
- Folder `status/`, plugin name `local.status`, title "Status", version 0.1.0, added to `chord.plugins` in `package.json` and to the README's list.
