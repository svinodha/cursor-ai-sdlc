---
name: sdlc-orchestrate
description: Runs the SDLC orchestrator loop—spawn stage sub-agents in order, point them at prior Markdown artifacts, and confirm outputs. Use when orchestrating the pipeline or spawning requirement-analysis through pr-creation sub-agents.
---

# SDLC orchestrate

## When to use

Use for the parent orchestrator agent only.

## Workflow

1. Read run context (story key, story workspace `outputs/<JIRA-KEY>/`, completed vs remaining stages).
2. For the current stage only, spawn the **named** sub-agent (do not do the stage work yourself).
3. Pass paths to `jira-story.md`, `clarifications.md` (if present), and prior stage `.md` files inside the story workspace.
4. Require stage Markdown outputs **and** (for implementation) all code to stay inside that folder.
5. After the sub-agent returns, confirm the artifact exists and is non-empty; summarize briefly.
6. **Clarifying questions gate (especially after `requirement-analysis`):** if the stage raised clarifying questions, present them clearly to the user and **stop to wait for answers**. Once answered, save answers to `outputs/<JIRA-KEY>/clarifications.md` and re-run the stage sub-agent to update its artifact before asking for approval.
7. **Stage approval gate (mandatory after every stage):** do **not** spawn the next stage automatically. Present the artifact path and brief summary, and ask the user to **approve** (proceed to next stage), **revise** (provide feedback to re-run the current stage), or **stop**. Only mark the stage approved and advance after explicit user approval (unless the user explicitly requested unattended/auto-approve mode).

## Branch per Jira run

- Run start: create or switch to `feature/<JIRA-KEY>-<slug>` from `main`. Do not start if unrelated uncommitted changes exist.
- PR stage is draft-only; do not push or open the PR.

## Resume

- Skip stages listed as already completed.
- Continue from the first remaining stage.

## Do not

- Skip ahead, chain, or merge multiple stages into one turn without user approval between stages
- Silently assume answers to blocking clarifying questions when the user is available
- Print secrets or `.env` values
