# Pipeline

A quiet panel right of the chat in [Pi Roam](https://github.com/earendil-works/pi) that says what a pipeline run is doing: how many agents are at work, whether one of them or the whole run is stuck, which worktrees it made and what is still unmerged. It is for the long stretch after [`/pipeline`](https://github.com/forktheseguys/pipeline) starts, when the chat says nothing. That skill is [a separate install](https://github.com/forktheseguys/pipeline#install).

![The panel right of a chat that started a pipeline run](../docs/pipeline.png)

```text
Pipeline
◌ Running                ticked 33s ago

Agents · 2
⚒ Build                       2 working
├ ◌ share-button                    10m
└ ◌ share-sheet             try 2 · 10m
◎ Review                        waiting

Work
◑ Tasks                   ▬▬▭▭▭  1/4
▢ Worktrees                   2 · 1 old
⑂ Unmerged          2 commits · 1 older
```

- **Pipeline** is the newest run of the checkout the chat works in: planning, running, wrapping up, or how it ended and how long ago. A blocked run names its first blocker.
- **Agents** lists the run's workers by role, and under **Subagents** the chat's own subagents: the ones at work, then the failed ones. Press one to open its tab.
- **Work** counts the tasks, the pipeline's worktrees and the commits on its branches that your current branch doesn't have. Press a row and its list unfolds below it, indented: every task, the worktrees by run, the unmerged branches. Press again to fold it.

## What "stuck" looks like

- **No tick.** In Pi a run only moves while a chat's agent watches it. When nobody has ticked it for two minutes, the run's row turns to a warning and says for how long.
- **Quiet.** A worker the pipeline has seen nothing from for five minutes, the moment the pipeline itself asks it for a sign of life.
- **Gone.** A worker the run still counts on, but Pi says it failed or was stopped.
- **Finished** is not stuck: the worker's part is done and the run is checking it.

The two-minute and five-minute marks are the run's own settings, where it has them.

## Where it is, and when it is gone

The panel stands in the free space right of the chat and never moves the chat. So it needs a margin: about 1180 px of chat pane at the least, and under roughly 1250 px it takes a tight form with shorter words. It is gone while any view shows right of the chat (close it, or hide the views with Framelift's right-panel button), on a phone, and when there is nothing to say.

In a folder that never ran a pipeline, the panel shows the agents alone for as long as one of the chat's subagents is at work, and is gone when they are done.

It stays after a run ends for as long as the run left something behind, a worktree or an unmerged branch, and is gone once the checkout is clean. It belongs to the checkout, so every chat working in that folder shows it.

## How it works

The plugin's server part reads the checkout on the machine the chat works on: the pipeline's run files under `.pipeline/runs/`, and git's worktrees and `pipeline/…` branches. It writes nothing and runs none of the pipeline's commands. It reads when the panel shows, when a chat or a subagent finishes a run, when you come back to the window, and every 20 seconds while a run is live and the panel is in view.

Whoever can see a chat's Changes can see its panel. A chat you can only read has no input, and so no panel.

It only reports: stopping, resuming, merging and cleaning up stay with the chat's agent and with you.

## License

[MIT](../LICENSE). The icons were drawn for this plugin.
