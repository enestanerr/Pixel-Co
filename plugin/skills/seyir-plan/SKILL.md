---
name: seyir-plan
description: Turn a request of more than a couple of steps into a plan the person can follow in Seyir, and keep each step's state current while working. Use before starting multi-step work in a project Seyir watches.
---

# Plan the work so the person can follow it

Use this when the person asks for work that takes more than two or three steps (a feature, a
refactor, a fix that touches several files), before you start changing anything.

## Tools

The Seyir MCP server of this plugin (`seyir`) provides:

- `plan_report`: the plan, as steps with a short plain-language title and a stable id.
- `step_update`: a step started, finished, was skipped or is blocked (with the reason).
- `log_note`: a one-line note the person should see (a decision, a surprise).
- `checkpoint`: a short summary when a phase of the work is done.

## What to do

1. Break the request into steps a non-developer can follow. Titles say what changes for the
   person, not which file you edit. Give every step a stable id (`s1`, `s2`, ...).
2. Call `plan_report` with those steps before the first change.
3. Call `step_update` when each step starts and when it ends. A step you drop is `skipped`, one
   you cannot finish is `blocked`, with one sentence on why.
4. If the plan changes on the way, report it again with `plan_report`, keeping the ids of the
   steps that stay.

## What to report

At the end, tell the person which steps are done, which were skipped or blocked and why, and
what is left for them to decide.

## When the tools are missing

If none of these tools is available, the engine is not running or the plugin is not set up:
say so in one line (`seyir start`, then `seyir setup --level 3`), write the plan as a short
numbered list in your answer instead, and go on with the work.
