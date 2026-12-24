# Status

One quiet line above the chat input in [Pi Roam](https://github.com/earendil-works/pi): how many subagents are working, how many files are uncommitted, and how many commits the branch is ahead of main. A part with nothing to say isn't drawn, and with none there is no line.

Press the subagents to list them; a row opens that subagent's tab, and Archive puts it away. Press the files or the commits to open Changes.

## How it works

The line takes the place of Pi's own subagents chip, the one spot above the input. Turn **Status** off and the chip is back. Pi's chip lists more (a search, the archived ones, Archive all); for those, turn Status off.

The files and commits come from Pi's version control, for the folder the chat works in. They are read when a chat or a subagent finishes a run and when you come back to the window, never on a timer. "Ahead of main" counts the commits since the branch left the default branch, not what is pushed.

An update that changes Pi's chip can need a change here.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). Icons from [Lucide](https://lucide.dev).
