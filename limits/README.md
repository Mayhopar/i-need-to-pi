# Limits

A ring at the foot of [Pi Roam](https://github.com/earendil-works/pi)'s sidebar for each Claude and Codex subscription signed in to Pi: how much of its tightest limit is used, a single model's own limit aside. Amber from 70%, red from 90%. Point at one for every limit, its reset, the account and the plan.

![Claude's limits, with the rings at the sidebar's foot](../docs/limits-dark.png)

## How it works

While a chat's agent runs, the plugin asks Anthropic and OpenAI for the limits, at most every three minutes per account. It signs that request with what Pi gives an agent for a model request, sends it only to the account's own provider, and never stores it. Only percentages, reset times, the plan and the email are kept, on this Pi, and only its owners see them.

With no chat running, the last numbers stay, with how old they are.

Neither provider documents these addresses, so an update of theirs can stop the rings. API keys have no such limits and show no ring.

The look, and how to read the limits, come from [Paradev](https://github.com/paradevai/paradev).

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). The Claude and OpenAI marks belong to their owners.
