---
name: seyir-izlenebilir
description: Make a project easy to follow in Seyir by proposing a plan file and a progress file, written only after the person approves them. Use when the person asks to make the project trackable or when a project has no plan Seyir can show.
---

# Make the project easy to follow

Use this when the person asks to make the project trackable, or when Seyir shows no plan for a
project that clearly has one in someone's head.

## Tools

The Seyir MCP server of this plugin (`seyir`) provides:

- `project_map`: what the project is and how it is laid out.
- `ask_user`: a question to the person, through Seyir.
- `log_note`: a one-line note the person should see.

## What to do

1. Read the project with `project_map` and ask the person what the project should do next.
2. Draft two files and show each to the person before writing it: a plan file (`PLAN.md`:
   phases and work items) and a progress file with a status table, both filled in from what the
   person said.
3. Write them only once the person approves.
4. Do not write the tracking section of the instruction file (`CLAUDE.md` or `AGENTS.md`)
   yourself. Ask the person to add it with `seyir setup --contract <project folder>` or on the
   Connection page of Seyir, which show the change, ask for approval and keep a backup.

## What to report

Which files you wrote (or why you did not), and the command or page the person uses to add the
tracking section.

## When the tools are missing

If these tools are not available, the engine is not running or the plugin is not set up: say so
in one line (`seyir start`, then `seyir setup --level 3`). You may still draft the two files in
your answer and write them once the person approves.
