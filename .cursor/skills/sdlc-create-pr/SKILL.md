---
name: sdlc-create-pr
description: Drafts and creates the closing pull request for an SDLC pipeline run, linking Jira and stage artifacts without secrets. Use for pr-creation stage or finalizing pipeline delivery.
---

# SDLC create PR

## Steps

1. Treat `outputs/<STORY-KEY>/` as the deliverable workspace (artifacts + code).
2. Read prior artifacts there, especially `verification.md`.
3. Draft title + body focused on **why**; scope the PR to that story folder when possible.
4. Link Jira story and stage artifacts.
5. Include a short test plan from verification evidence.
6. The story branch `feature/<STORY-KEY>-<slug>` already exists (created by the orchestrator at run start). Record its name in the output.
7. **Draft-only:** do not push and do not run `gh pr create`. Leave a ready body plus the exact push and `gh pr create` commands for the human to run.
8. No force-push; never include secrets/`.env` in the PR.

## PR body skeleton

```markdown
## Summary
- ...

## Jira
- <STORY-KEY> — <url>

## Artifacts
- requirement-analysis.md … verification.md

## Test plan
- [ ] ...
```
