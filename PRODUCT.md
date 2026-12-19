# Codex Usage

A companion for people who want to understand how much a Codex chat uses and why.

## What the user sees

The Mac counter beside Share shows the cumulative chat total and an estimate of the chat’s share of this week’s allowance. A click opens Credits, which groups the estimate by new context, reused context and model replies. Compare shows the same chat’s weekly share across plans. Advanced lets the user inspect input, review file reads and match commands to outputs by run number. The optional Codex plugin provides a smaller summary for its host thread.

## Counting rules

- Add cumulative input and output to obtain the chat total. Count cached input once. A context reset only affects the latest request.
- Attribute each request’s full input to the action that preceded it. Distinguish this from the size of recorded file and command text.
- Estimate this chat’s share from changes in the same account’s weekly quota and weighted activity during that period. Never fill a missing chat share with account-wide usage.
- Compare this chat’s share across supported plans using the recorded model and bundled, unofficial capacity ratios. Keep projections above 100% visible.
- Use complete model and token records for standard credit estimates. Hide estimates that cannot be reconciled.
- Treat missing data and measured zero as separate states. Discard the previous chat’s details on a switch.

## Scope

Read local Codex records. The plugin returns only the requesting chat’s metrics. Only an explicit click on Explain usage sends a question to the active Codex chat. Include validated counts and fixed activity categories only. Protect drafts, reject mismatched chats and never retry a send automatically. Do not execute commands from history or open project files. Load the source report only on demand and release it when the panel closes. Keep screenshots and tests on synthetic records.
