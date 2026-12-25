# Pipeline panel: design

A seventh plugin in this bundle, `local.pipeline` in `pipeline/`, title "Pipeline", version 0.1.0, with its own switch.

## Intent

After `/pipeline` starts, the chat goes quiet for a long time and says nothing about what is happening underneath. The
owner can't tell how many agents are running, whether one of them (or the whole run) is stuck, which worktrees it made
and what it will leave unmerged in the checkout. The panel answers those four questions at a glance, from the chat,
without opening anything. Its look follows the panel of Linear's review screen the owner attached: quiet section
labels, rows of an icon, a name and a word at the right, children hung on a thin tree line, a small segmented bar.

## What the person sees

In the free space right of the chat's column, in the chat's own pane:

```text
│ Chat  +                                                                    │
│                                                        Pipeline            │
│                   /pipeline Add a share button         ◌ Running   33s ago │
│    The plan passed my audit, so the run is going.                          │
│    …                                                   Agents · 2          │
│                                                        ⁙ Build   2 working │
│                                                        ├ ◌ …hare-button 10m│
│                                                        └ ◌ …hare-sheet  10m│
│                                                        ○ Review    waiting │
│                                                                            │
│                                                        Work                │
│    ◌ 2 subagents working   ± 3   ↑ 4                   ◑ Tasks  ▬▬▭▭  4/11 │
│   [ Message Pi…                              ]         ▢ Worktrees 2·23 old│
│                                                        ⑂ Unmerged 4 commits│
```

Three sections, each a muted label over its rows. A row is an icon, a name, and a word or figure at its right.

### Pipeline: the run

One row for the newest run of the checkout, and sometimes one line of small text under it.

| The run | Icon | Name | At its right (tight) | Tone | Line under it |
| --- | --- | --- | --- | --- | --- |
| `clarifying`, no task list written yet | working | Planning | time since the request: `4m` | normal | |
| `clarifying`, its task list written | planned | Planned | `not started` | muted | |
| `clarifying`, requested more than 24 hours ago | planned | Planning or Planned, as above | `3d ago` | muted | |
| `running`, ticked within the lease | working | Running | `ticked 33s ago` (`33s ago`) | positive | |
| `summarizing`, ticked within the lease | working | Wrapping up | `ticked 12s ago` (`12s ago`) | positive | |
| `running` or `summarizing`, no tick for longer than the lease | warning | as above | `no tick for 6m` (`no tick 6m`) | warning | `It only moves while a chat watches it.` |
| `completed` | done | Done | `2h ago` | positive | |
| `blocked` | blocked | Blocked | `2h ago` | negative | the first blocker: `<task>: <its reason>` |
| `failed` | blocked | Failed | `2h ago` | negative | the run's reason |
| `quarantined` | warning | Quarantined | `2h ago` | warning | the run's reason |
| `stopped` | stopped | Stopped | `2h ago` | muted | |
| any other status | stopped | the status's own word | | muted | |
| its file can't be read or isn't what is expected | stopped | Can't read the run | | muted | |

- The **newest run** is the one whose state file changed last. Earlier runs show only through what they left behind.
- The **last tick** is when the run's state file last changed: every tick of a live run saves it. The **lease** is the
  run's own (`lease_ttl_ticks × tick_seconds` of its settings, two minutes by default).
- "It only moves while a chat watches it." is drawn only in a checkout bound to Pi (`.pipeline/project.json` says
  `roam`): there a run ticks only while a chat's agent watches it, which is the stall nobody can see today. A checkout
  bound elsewhere gets the warning without the line.
- A terminal run's `2h ago` is the age of its state file's last change.
- Planning turns into Planned when the run's `tasks.json` exists: the planner writes it last, and a continuation
  prepared from an earlier run has it from the start. The same rule in every chat, since a `clarifying` state file
  carries no sign of life. Planned waits for someone to start it and nothing in it changes by itself.
- A run is **current** while it is `running` or `summarizing`, or `clarifying` and requested less than 24 hours ago
  (the pipeline's own ceiling for a goal). It is **live** while current and not Planned. A plan nobody started stops
  being current after a day, so it can't hold the panel for good; one such run sat on this Mac for three days.
- The first blocker is the first blocked task whose reason is its own (not `dependency_blocked`). More than one: the
  line ends with `+N more`. The line is cut to two lines of text; the whole reason is the row's tooltip.

### Agents: who is working

The label carries the number of the run's workers at work now: `Agents · 2`, plain `Agents` at none.

- While the run is `running`: a **Build** row and a **Review** row, always both. At its right `N working`, or `waiting`
  (muted) at none. If any of its workers is quiet or gone, the count gives way to `N quiet` or `N gone` in that tone.
- While Planning: a **Plan** row, its one child the planner, named `plan`. While `summarizing`: a **Summary** row, its
  child named `summary`. Same words.
- Under a role, one child row per worker, hung on the tree line: the task's name, and at its right how long its
  attempt has run (`10m`). A second or third attempt reads `try 2 · 10m` (tight: `10m`).
- A worker's state is decided in this order, the first that holds:
  1. **Starting**: the run has asked for it and has no name yet (`spawn_intent`), or its task is under review with no
     reviewer named (a reviewer being replaced). `starting`, muted.
  2. **Finished**: its work is in and the run has yet to take it. On disk, a task still `building` that already has
     its `commit` and `review_worktree` (the pipeline runs its checks before the review starts, for minutes); or,
     where the worker is a subagent of this session, Pi says it ended its turn. `finished`, muted. Whether the run is
     checking the work or not ticking at all is the Pipeline row's to say.
  3. **Gone**: Pi says that subagent failed or was stopped while the run still counts on it. `gone`, negative tone.
     The run notices at its next tick; the panel says so now. Known only for this session's subagents.
  4. **Quiet**: nothing seen from it for half the run's stall limit (`permission_stall_minutes / 2`, five minutes by
     default: the moment the pipeline itself asks the worker for a sign of life). Icon quiet, `quiet 14m`, warning
     tone. How "nothing seen" is measured depends on what can be known:
     - a subagent of this session: now, minus the later of Pi's last activity of it and the run's `last_activity`;
     - any other worker (the run is driven from another chat): the run's files alone, as of its last tick, since
       `last_activity` is only written in a tick. Quiet if the pipeline has itself asked it for a sign of life
       (`watchdog.nudged`) and at the last tick still had seen nothing for that long; the figure is that tick's.
       A run that stopped ticking therefore never turns its workers quiet by itself: that stall is the Pipeline
       row's.
  5. **Working**: otherwise.
- Finished and starting workers are drawn but are not "at work": they are left out of `Agents · N` and `N working`.
- A press on a worker's row opens that subagent's tab, where the worker is a subagent of this session. Elsewhere (the
  run is driven from another chat) the row is plain text.
- **The chat's own subagents** (0.1.2, the owner's ask on seeing a chat with a planner at work and `None running`
  in the panel): after the run's roles, a **Subagents** row over the session's subagents that are no worker of the
  live run. Listed: the ones at work (quiet where Pi has seen nothing new from one for the quiet time, five minutes
  where no run says otherwise), then the failed ones. Not listed: one that ended its turn or was stopped, and a
  failed worker of an earlier run (that run's story). The row's words: `N quiet`, else `N working`, else `N failed`.
  A press on one opens its tab. They count in `Agents · N` while at work.
- Nobody to list: one muted row, `None running`.

### Work: what it made

- **Tasks**: a bar and `4/11` (accepted of all). The bar's segments in order: accepted (positive), in progress
  (building or reviewing, warning stripes), blocked or failed (negative), pending (the track). Its icon is the
  tasks icon, and the done icon once all are accepted. Not drawn while the run's state has no tasks (before it is
  started).
- **Worktrees**: the pipeline's worktrees in this checkout (git worktrees under the pipeline's runs folder).
  While the run is current: `2 · 23 old` (the newest run's, then earlier runs'); `2` or `23 old` when the other is
  zero. Once it isn't: `25 left over` (tight: `25 left`), warning tone. `none`, muted, at zero.
- **Unmerged**: commits on the newest run's branch (`pipeline/<run>`) that the checkout's current branch doesn't have:
  `4 commits`. Where earlier runs' branches also hold such commits: `4 commits · 7 older` (branches). A tight panel
  has room for the count alone (`4`); its tooltip and its list say the rest. Warning tone once the run isn't current.
  `none`, muted, at zero.

A press on Tasks, Worktrees or Unmerged unfolds its list below the row, indented and hung on the tree line as a
role's workers are; the next press folds it again (0.1.1, the owner's ask after the first look: 0.1.0 opened a list
beside the panel). What is unfolded stays so while the page lives, also when the panel was gone in between.

- Tasks: every task in the plan's order, its icon saying how it stands, and its word where there is room
  (`accepted`, `building`, `reviewing`, `blocked`, `pending`); its attempt and its reason are its tooltip's.
- Worktrees: grouped by run under the run's name, the newest first and marked `newest`: each folder's name, and its
  commit (short) where there is room; its branch and its run are its tooltip's.
- Unmerged: each `pipeline/…` branch holding commits the current branch lacks, by its run's name, the newest run's
  first, with its count.

The lists only show. A long one (a checkout with a hundred worktrees) makes the panel scroll in itself.

### Where it stands, and when it is gone

The owner chose "in the margin" from three layouts in a mockup (kept, uncommitted, at
`.superpowers/brainstorm/panel-room.html`; its measures are the ones below).

- The chat's column is Pi's own: at most 832 px, centred in its pane. **The panel never changes it.** It starts 8 px
  right of the column and ends 16 px before the pane's right edge, at most 260 px wide. Its top is 16 px below the top
  of the pane's content, and it stays there while the chat scrolls. Taller than the room it has, it scrolls in itself.
- **Tight** is a panel narrower than 200 px: the shorter words of the tables above, a 40 px bar instead of 64 px, and
  a worker's name that doesn't fit keeps its end (`…hare-button`), since task names mostly differ there. Every row's
  tooltip has its whole name and words.
- **Gone** when:
  - any view shows right of the chat (another view's pane lies right of the chat's; one below it, a terminal, is no
    matter). Closing those views, or hiding them with Framelift's right-panel toggle, brings it back;
  - the margin would leave it less than 150 px (a chat pane under about 1180 px: a 14-inch screen with the sidebar
    open leaves 162 px, a 1280 px window with the sidebar open leaves none);
  - on a phone;
  - there is nothing to say: the chat's folder is in no git checkout, the checkout has no pipeline runs, or the newest
    run isn't current and nothing is left (no pipeline worktree, no unmerged pipeline branch).
- With no pipeline to speak of (no runs in the checkout, or the newest is over and left nothing), the Agents
  section stands alone, with no Pipeline and no Work, for as long as one of the chat's subagents is at work (0.1.2).
  A failed one alone doesn't hold the panel.
- So the panel stays after a run ends for as long as it left something, and is gone once the checkout is clean.
  A checkout full of leftovers shows it in every chat until they are cleared: that is the point.
- It belongs to the checkout, not to the chat that started the run: every chat working in that checkout shows it.
- Text at 13 px on 20 px lines, rows at least 28 px, section labels and right-hand words at 12 px in the muted color,
  22 px between sections, tree lines in the border color. No card, border or background. Facelift's tokens only.
- The working icon turns; nothing moves under `prefers-reduced-motion`.

## Goals

- The four questions answered from the chat, without a click: how many agents, are they stuck, which worktrees, what
  is unmerged.
- The stalls told apart: a run nobody ticks, a worker gone quiet, a worker that is gone.
- Works when it is needed most: while nobody watches the run, and after it ended.
- Looks as if it came with the bundle. Off means gone, and nothing else changes; it needs no other plugin of the bundle.

## Non-goals

- No actions: no stop, resume, merge, or removing worktrees. The panel reports; the chat's agent and the owner act.
- No history of runs, no logs, reports or diffs, no token or cost figures, no deadline or spawn counts.
- No place of its own when it is gone (a narrow window, the right panel open, a phone). Pi's own subagents chip
  above the input stays the minimum there (the bundle's Status line, which said more, went with 1.6.0).
- Worktrees and branches the pipeline didn't make are not counted.
- No tools for agents: they read a run with the pipeline's own commands.
- No settings.

## Anti-goals

- **Crying wolf.** A stall is claimed only from what was read. Times count on from an answer's own clock, and after
  three reads in a row fail the Pipeline row says `Can't read the run`, muted, and the times stop, instead of an old
  answer aging into "no tick for 9m".
- **Costing.** Reading must not wake a session's worker, must not make the agents' own git wait (no locks), and must
  not poll when no run is live or nobody can see the panel.
- **Covering or moving the chat.** The panel takes only empty margin and never changes the chat's layout.
- **Leaking.** Someone who may not read the checkout learns nothing of it from the panel.

## What it reads

All on the machine the chat works on, in the checkout holding the chat's folder (if that is itself a linked worktree,
its main checkout). Nothing is written, and the pipeline's own commands are not run.

| Fact | From |
| --- | --- |
| the runs | the folders of `<checkout>/.pipeline/runs/` (it may be a link to another folder: followed) |
| the newest run, its last tick | each run's `state.json`: the one changed last, and when |
| the run | that `state.json`: `status`, `reason`, `created_at`, `started_at`, `integration_branch`, `clarify_thread_id`, `settings.limits`, of each task `id`, `status`, `attempt`, `thread_id`, `spawn_intent`, `attempt_started_at`, `last_activity`, `watchdog.nudged`, `commit`, `review_worktree`, `reason`, and of `summary` (a worker like a task's) `status`, `thread_id`, `spawn_intent`, `attempt_started_at`, `last_activity` |
| planned | whether the run's `tasks.json` exists |
| bound to Pi | `<checkout>/.pipeline/project.json`, `project_id` is `roam` |
| worktrees | `git worktree list --porcelain`: those under the runs folder, each one's run from its path |
| unmerged | the `pipeline/*` branches and how many commits each has that `HEAD` lacks |
| a worker's life in Pi | the session's agent thing: its subagents by name (a worker's `thread_id` is its subagent's name, `pipeline-<role>-<hex>`), their run and last activity. Read on the page, as Pi's own subagents chip reads them. |

The state file is the pipeline's, not ours: it is read as input. A field missing or of another type than expected
makes that fact absent, never a crash; a file over 8 MB is not read. Seen in real runs: up to 520 KB, 11 tasks, written
whole at each save (atomically, so a read never sees half a file).

## How it maps onto Pi 1.10

| Point | Pi's API | Notes |
| --- | --- | --- |
| A place inside the chat's pane | `composerPart(self, { slot: "footer", … })`, drawing nothing in the footer | The way Framelift's apps reach a session's area. Its props give the session and conversation (`where`). The panel is drawn from it into the chat's pane. A reader without Send has no composer, so no panel: accepted. A subagent's tab has a composer too: only the part in the chat's own pane draws. |
| Is anything right of the chat; how wide is the margin | measured on the page: the chat's pane against its area (`useSessionTabs().area`), the column against the pane | The layout's and the transcript's elements are found by their place and data attributes (`[data-pane-body][data-pane]`, the dock's `data-main-foot`), as Framelift finds them. Internal to Pi: the page test holds them. |
| Where the chat works | `useConversationLocation(session, undefined)` | Machine and folder. |
| The facts from the machine | a remote of the plugin's own, served on the server per session, one method `read({ at })` | Reaches the machine anew at each read (`reachMachine`, the host's `env`: its files, and git run as a program, no shell), as `pi.vcs` does. |
| Who may read | admitted as `Vcs` admits: a person or agent present in the session; each read checks the caller's reach on that machine (`placeReachNow`: Use or Read for a person, Work for an agent), and a person with Read alone only inside the session's folders | The same people who can see the session's Changes. |
| Subagents | `useSessionAgent(session, ["subagents", "conversations"])`, `useOpenConversation()` | As Pi's own subagents chip. |
| Lists | rows of the panel itself, folded and unfolded | 0.1.0 used Pi's `Popover`. |

Git runs as Pi's own reviews run it: the program itself, no optional locks, no prompts, no pager, a time limit on each
command (15 s), its output bounded. A machine without git, or a folder in no repository, answers "nothing".

The answer is bounded: at most 200 tasks, 100 worktrees and 100 branches (each list says when it was cut, and a cut
count is written `100+`), reasons cut at 300 characters. It carries the machine's clock at the read, so ages are right
whatever the browser's clock says, and count on from when the answer arrived.

Other plugins' tokens and registries are named or imported the way the bundle's plugins already do (see
`limits/web.tsx`, `framelift/web.tsx`); nothing is imported from another plugin of this bundle.

## When it reads

- When a chat with a folder shows, and when its folder changes.
- When a run of any of the session's conversations ends (the pipeline's watch is such a run) and when a subagent
  starts or ends.
- When the window gets the focus back, at most once in five seconds.
- Every 20 seconds, only while the last answer says the newest run is live (see "Pipeline: the run"), the page is
  visible and the panel is not gone for want of room. Coming back into view reads at once.
- A failed read keeps the last answer (see "Crying wolf" for three in a row).

Between reads the page counts the times on by itself, so "ticked 33s ago" moves without asking anything.

## Approaches

**Where the panel's room comes from.** Shown as a mockup with the window's width, both sidebars and the run's state to
play with.

1. *In the margin (picked by the owner).* The chat never moves; the panel takes what the margin leaves, and is gone
   where that is too little. Nothing of Pi's layout is overridden.
2. *Its own column.* The chat always makes room for a fixed 280 px. More room for names, but the chat jumps sideways
   whenever the panel comes or goes, and Pi's centring of the chat has to be overridden from outside.
3. *Margin, shift if tight.* As 1 where there is room, as 2 where there isn't. The same override, less often.

**Where the facts come from.**

1. *The plugin reads the checkout itself (picked).* A server part reads the run's files and asks git. Works while
   nobody watches the run and after it ends; the pipeline isn't touched.
2. *The pipeline reports to the plugin.* Its watch pushes each tick through a tool. Fresh to the second, but blind once
   the watch stops (the very stall to show), blind to what earlier runs left, and the pipeline's own code must change.
3. *The page reads the files through Pi's Files.* No server part, but the page can't ask git which branches are
   unmerged, and it would pull the whole state file into the browser at every read. Dropped.

**Where it lives.**

1. *A plugin of its own (picked).* Its own switch, hooked into the chat as Framelift's apps are.
2. *Inside Status* (the bundle's line above the input, removed since). One plugin fewer, and Status already sat in the
   chat's pane. But Status would gain a server part,
   and the line couldn't be had without the panel.

## Icons

Drawn for this plugin by GPT-6.3 Astra (the owner's choice), not taken from Lucide. Fourteen: the run's `done`,
`blocked`, `warning`, `stopped`, `planned`; the roles `plan`, `build`, `review`, `summary`; `subagents` (0.1.2: a grid
of dots, as the reference's own); a worker's `quiet`; and `tasks`, `worktrees`, `unmerged`. "Working" is Pi's own
working mark.

They must sit beside the bundle's Lucide icons without standing out: a 24 grid, outlines only, `stroke: currentColor`,
width 1.5, round caps and joins, readable at 16 px, given as path data for the bundle's `Icon` helper (see
`status/icons.tsx`). The reference's own icons set the mood: a ring, a half-filled ring, a ticked disc, a grid of dots.
They are the bundle's own work, so no third-party notice. The owner sees them on a sheet (16 and 32 px, light and
dark) before they go in.

## How it gets made

- The design is written on Claude Fable 5.2, and so is its review (the owner's choice). The owner asked for the
  build straight after the design, so there is no separate plan document: the same model planned and built it.
- The icons are drawn by a subagent on GPT-6.3 Astra, from the brief above.

## Checked

Against the bundle at `7dc8110`, Pi Roam 1.10.0, and real runs on this Mac:

- A live run's state file changed at every tick (33 s old while two builders worked), and its tasks carried
  `thread_id: pipeline-build-<hex>`, `attempt_started_at`, `last_activity` and a worktree under
  `.pipeline/runs/<run>/worktrees/`.
- One checkout held 25 pipeline worktrees from six runs and nine `pipeline/…` branches, eight of them with one to four
  commits its current branch lacked. Run statuses met across this Mac's checkouts: `clarifying`, `running`, `blocked`,
  `stopped`, `completed`. Task statuses: `pending`, `building`, `reviewing`, `accepted`, `blocked`.
- Pi's transcript column is at most 832 px and centred (`plugins/transcript/column.module.css`). A composer part's
  props carry the session and conversation. A server facet can reach a session's machine and run git there
  (`plugins/vcs/vcs-object.ts`). The host's `env` reads files, lists folders and runs programs.
- The mockup's three layouts were measured at 1280, 1512, 1728 and 1920 px with the sidebar open and closed; the
  numbers above are from it.
- In the pipeline's controller: a builder's task stays `building`, with `commit` and `review_worktree` saved, while
  the checks before its review run; `last_activity` and `watchdog.nudged` are written only inside a tick; the planner
  is told to write `spec.md` and then `tasks.json` into the run's folder.
- A reviewer read this document as its builder before the owner did. Its three questions (a finished worker that its
  task still names, Planning against Planned without Pi's view of the planner, quiet workers in a run that stopped
  ticking) are answered in "Pipeline: the run" and "Agents: who is working".

## Left to the builder

- How the panel is drawn into the chat's pane from the composer's part (a portal into the pane, or fixed to its
  measured box), and how its measures follow resizes.
- The remote's exact shape and names, the server's caching of a state file while it hasn't changed, and how the
  newest state file is found cheaply among many runs.
- The git commands for branches (`for-each-ref` with `ahead-behind` where git has it, else a count per branch).
- Time words between the examples given (`33s`, `10m`, `2h`, `3d`: one unit).
- Tests: the pure parts (the words and tones for every row of the tables, which rows show, the place rule, reading a
  state file and git's output, with odd and broken input) under `node --test pipeline/test/`, in the style of
  `status/test`; the server's read on Pi's test server against a temporary repository with made-up runs, in the style
  of `graph/e2e/feed.e2e.ts`; the panel in a page (shown, gone with a view beside the chat, gone when narrow, back
  again) in the style of `framelift/e2e/apps.e2e.ts`.
- `requires` in `plugin.json`, the README in the bundle's voice, the changelog, `chord.plugins` and the README's list
  in the bundle, and the bundle's version.

## Built (0.1.0)

As designed, with these calls made on the way:

- **Files.** `facts.ts` (the answer's plain types and bounds), `read.ts` (a state file, git's worktrees and
  branches, read as input), `words.ts` (every row and its words), `place.ts` (the margin rule): all pure, tested by
  `node --test pipeline/test/`. `own.ts` (the same answer as schemas, and the remote `local.pipeline.status`),
  `server.ts`, `panel.tsx`, `icons.tsx`, `web.tsx`.
- **The newest run** is looked for among the three run folders changed last (a folder changes whenever its state file
  is replaced), then by the state files' own times. The server keeps the last state file's text while the file stays
  as it is.
- **Branches** are counted by git's `ahead-behind` in one command; an older git lists the unmerged ones and counts at
  most 30, one by one.
- **The machine's clock** is its own `date`, so ages are right on a machine whose clock differs from the server's.
- **The panel** is drawn into the chat's pane by a portal, from a hidden mark in the composer's footer; only its rows
  take the pointer, so a wheel over the rest still scrolls the chat. Coming back after it was gone, it shows the last
  answer at once and reads again.
- **The icons** are Astra's thirteen, as drawn.

Checked: the pure parts by 36 tests; the whole of it on Pi Roam's test server in headless Chromium, the bundle loaded,
against a real checkout with made-up runs, worktrees and branches (`pipeline/e2e/page.e2e.ts`: shown, its lists, gone
beside a view, tight, gone when narrow, read again on focus, no error in the page); and the reading and the words
against three real checkouts on this Mac (44, 11 and 9 runs; state files up to 527 KB parsed in 2 ms; answers of 3 to
15 KB; one checkout over the 100 worktrees an answer carries, shown as `100+ left over`).

Not checked by a test: a person with Read alone on the machine (the rule is `pi.vcs`'s, called the same way), and a
worker of a live run that is a subagent of the chat itself (finished, gone): its words are tested, its wiring is the
same as the chat's own subagents', which the page test holds since 0.1.2 (listed while at work, its tab opened by a
press, the agents alone in a folder with no pipeline).

