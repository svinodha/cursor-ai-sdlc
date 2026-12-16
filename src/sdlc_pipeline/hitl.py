"""Human-in-the-loop (HITL) helpers: clarifying questions and stage approval gates."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal

from sdlc_pipeline.stages import Stage

InputFn = Callable[[str], str]
OutputFn = Callable[[str], None]

_NONE_PATTERNS = re.compile(
    r"^(?:none|n/?a|no clarifying questions|no questions|_?\(none\)_?|-+)\.?$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ApprovalDecision:
    action: Literal["approve", "revise", "stop"]
    feedback: str = ""


def extract_clarifying_questions(markdown_text: str) -> list[str]:
    """Extract individual questions from the '## Clarifying questions' section."""
    lines = markdown_text.splitlines()
    in_section = False
    section_lines: list[str] = []

    for line in lines:
        stripped = line.strip()
        if re.match(r"^#{1,3}\s+clarifying\s+questions\b", stripped, re.IGNORECASE):
            in_section = True
            continue
        if in_section and re.match(r"^#{1,3}\s+", stripped):
            break
        if in_section:
            section_lines.append(line)

    if not section_lines:
        return []

    questions: list[str] = []
    current: list[str] = []

    def _flush() -> None:
        if not current:
            return
        text = " ".join(part.strip() for part in current if part.strip()).strip()
        if text and not _NONE_PATTERNS.match(text):
            questions.append(text)
        current.clear()

    for line in section_lines:
        stripped = line.strip()
        if not stripped:
            _flush()
            continue
        item_match = re.match(r"^(?:\d+[.)]|[-*+])\s+(.*)$", stripped)
        if item_match:
            _flush()
            current.append(item_match.group(1))
        elif current:
            current.append(stripped)
        else:
            # Standalone non-list line inside the section
            if not _NONE_PATTERNS.match(stripped):
                current.append(stripped)

    _flush()
    return questions


def prompt_clarifying_questions(
    questions: list[str],
    *,
    input_fn: InputFn = input,
    output_fn: OutputFn = print,
) -> list[tuple[str, str]]:
    """Prompt the user one-by-one for each clarifying question."""
    if not questions:
        return []

    output_fn("")
    output_fn("=" * 70)
    output_fn(
        f"[HITL] Requirement Analysis has {len(questions)} clarifying "
        f"question{'s' if len(questions) != 1 else ''}."
    )
    output_fn("Please answer each question (press Enter to skip / keep assumption).")
    output_fn("=" * 70)

    qa_pairs: list[tuple[str, str]] = []
    total = len(questions)
    for idx, question in enumerate(questions, start=1):
        output_fn(f"\nQ{idx}/{total}: {question}")
        answer = input_fn("Your answer: ").strip()
        qa_pairs.append((question, answer or "(no answer provided — keep assumption)"))

    output_fn("")
    return qa_pairs


def format_clarifications_markdown(
    story_key: str,
    qa_pairs: list[tuple[str, str]],
) -> str:
    """Format user answers to clarifying questions as Markdown."""
    lines = [
        f"# Clarifications — {story_key}",
        "",
        "Human answers to clarifying questions raised during Requirement Analysis.",
        "",
    ]
    for idx, (question, answer) in enumerate(qa_pairs, start=1):
        lines.append(f"## Q{idx}")
        lines.append(f"**Question:** {question}")
        lines.append(f"**Answer:** {answer}")
        lines.append("")
    return "\n".join(lines)


def prompt_stage_approval(
    stage: Stage,
    artifact_path: Path,
    *,
    input_fn: InputFn = input,
    output_fn: OutputFn = print,
) -> ApprovalDecision:
    """Prompt the user to approve, request revisions for, or stop after a stage."""
    output_fn("")
    output_fn("-" * 70)
    output_fn(f"[HITL] Stage {stage.number}/9 ({stage.title}) finished.")
    output_fn(f"       Artifact: {artifact_path.as_posix()}")
    output_fn("-" * 70)

    while True:
        choice = (
            input_fn(
                "Approve and proceed? [a]pprove / [r]evise / [s]top: "
            )
            .strip()
            .lower()
        )
        if choice in {"a", "approve", "y", "yes"}:
            return ApprovalDecision(action="approve")
        if choice in {"r", "revise"}:
            feedback = input_fn(f"Revision feedback for {stage.title}: ").strip()
            if not feedback:
                output_fn("Please provide revision feedback (or choose approve/stop).")
                continue
            return ApprovalDecision(action="revise", feedback=feedback)
        if choice in {"s", "stop", "n", "no", "q", "quit"}:
            return ApprovalDecision(action="stop")
        output_fn("Invalid choice. Enter 'a' (approve), 'r' (revise), or 's' (stop).")
