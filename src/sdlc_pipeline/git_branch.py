"""Per-story git branch management: one feature branch per Jira run, cut from the base branch."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

DEFAULT_BASE_BRANCH = "main"
_MAX_SLUG_LENGTH = 50


def story_branch_name(story_key: str, summary: str) -> str:
    """Build `feature/<JIRA-KEY>-<slug>` from the story key and summary."""
    slug = re.sub(r"[^a-z0-9]+", "-", summary.lower()).strip("-")
    slug = slug[:_MAX_SLUG_LENGTH].strip("-")
    name = f"feature/{story_key}-{slug}" if slug else f"feature/{story_key}"
    return name


def _git(repo: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", *args],
        cwd=str(repo),
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout.strip()


def _unrelated_changes(repo: Path, story_key: str) -> list[str]:
    """Return changed paths that are outside outputs/<story_key>/."""
    porcelain = _git(repo, "status", "--porcelain")
    story_prefix = f"outputs/{story_key}/"
    unrelated: list[str] = []
    for line in porcelain.splitlines():
        if not line.strip():
            continue
        path = line[3:].strip().strip('"').replace("\\", "/")
        if not path.startswith(story_prefix):
            unrelated.append(path)
    return unrelated


def ensure_story_branch(
    repo: Path,
    story_key: str,
    summary: str,
    *,
    base: str = DEFAULT_BASE_BRANCH,
) -> str:
    """Create (or switch to) the story branch cut from `base`. Returns the branch name.

    Refuses to continue when there are uncommitted changes outside the story
    folder, so unrelated work never ends up in the story branch.
    """
    branch = story_branch_name(story_key, summary)
    current = _git(repo, "rev-parse", "--abbrev-ref", "HEAD")
    if current == branch:
        return branch

    unrelated = _unrelated_changes(repo, story_key)
    if unrelated:
        listed = "\n  ".join(unrelated[:20])
        raise RuntimeError(
            "Cannot create story branch: uncommitted changes outside "
            f"outputs/{story_key}/. Commit or stash them first:\n  {listed}"
        )

    existing = _git(repo, "branch", "--list", branch)
    if existing:
        _git(repo, "checkout", branch)
        print(f"[orchestrator] switched to existing branch {branch}", flush=True)
    else:
        _git(repo, "checkout", "-b", branch, base)
        print(f"[orchestrator] created branch {branch} from {base}", flush=True)
    return branch
