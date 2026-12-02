---
name: seyir-eksikler
description: Find the project's most important gaps (untested code, missing docs, risky spots) with Seyir and close the few that can be closed safely, one at a time. Use when the person asks what is missing, weak or risky in the project, or to close gaps.
---

# Find and close the project's gaps

Use this when the person asks what is missing or weak in the project, or asks you to close gaps.

## Tools

The Seyir MCP server of this plugin (`seyir`) provides:

- `gaps`: the gaps the engine found, most important first.
- `impact`: what a change to a file reaches, and the tests related to it.
- `project_map` and `find`: where things are, without reading the whole tree.
- `plan_report` and `step_update`: the plan of the gaps you close, and each step's state.
- `ask_user`: a question to the person, through Seyir.

## What to do

1. Call `gaps`. Choose the three most important gaps you can close safely.
2. Report them as a plan with `plan_report` before you start.
3. Close them one at a time: `step_update` when each starts and ends; run the tests `impact`
   names for the files you changed.
4. Before a change you are not sure the person wants, ask with `ask_user` and wait.

## What to report

The gaps you closed and how you checked each (the tests and their result), the gaps you left
and why, and the ones that need the person's decision.

## When the tools are missing

If `gaps` is not available, the engine is not running or the plugin is not set up: say so in
one line (`seyir start`, then `seyir setup --level 3`). Do not guess the gaps from a full read
of the project; ask the person which area to look at first.
