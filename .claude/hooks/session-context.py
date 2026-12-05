#!/usr/bin/env python3
"""SessionStart hook.

Prints the current phase, recent learning-log titles and any country pack
past its review date, so each session starts with the same context.
Output on stdout is added to the session context. Always exits 0.
"""
import datetime
import os
import re

PROJECT_DIR = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())
RECENT_LEARNINGS = 5


def read(path: str) -> str:
    try:
        with open(os.path.join(PROJECT_DIR, path), encoding="utf-8") as handle:
            return handle.read()
    except OSError:
        return ""


def current_phase() -> str:
    match = re.search(r"^## Current phase:\s*(.+)$", read("CLAUDE.md"), flags=re.MULTILINE)
    return match.group(1).strip() if match else "unknown"


def recent_learnings() -> list:
    titles = re.findall(r"^### (\d{4}-\d{2}-\d{2}: .+)$", read("docs/learning-log.md"), flags=re.MULTILINE)
    return titles[:RECENT_LEARNINGS]


def overdue_packs() -> list:
    packs_dir = os.path.join(PROJECT_DIR, "packs")
    if not os.path.isdir(packs_dir):
        return []
    today = datetime.date.today().isoformat()
    overdue = []
    for code in sorted(os.listdir(packs_dir)):
        match = re.search(
            r"^next_review:\s*['\"]?(\d{4}-\d{2}-\d{2})",
            read(f"packs/{code}/pack.yaml"),
            flags=re.MULTILINE,
        )
        if match and match.group(1) < today:
            overdue.append(f"{code} (review was due {match.group(1)})")
    return overdue


def main() -> None:
    lines = [f"Admissions OS. Phase: {current_phase()}."]
    learnings = recent_learnings()
    if learnings:
        lines.append("Recent learning-log entries (read docs/learning-log.md before related work):")
        lines.extend(f"  - {title}" for title in learnings)
    packs = overdue_packs()
    if packs:
        lines.append("Country packs past their review date. Do not rely on their figures: " + ", ".join(packs))
    print("\n".join(lines))


if __name__ == "__main__":
    try:
        main()
    except Exception:  # a broken context hook must never block a session
        pass
