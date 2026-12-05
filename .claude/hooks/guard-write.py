#!/usr/bin/env python3
"""PreToolUse hook for Write, Edit and MultiEdit.

Blocks writes that would put secrets or real personal documents in the
repository, or rewrite an applied migration. Exit code 2 blocks the call.
"""
import json
import os
import re
import sys

SECRET_PATTERNS = [
    (r"AKIA[0-9A-Z]{16}", "AWS access key ID"),
    (r"-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----", "private key"),
    (r"\bsk-ant-[A-Za-z0-9_\-]{20,}", "Anthropic API key"),
    (r"\bsk_(live|test)_[A-Za-z0-9]{16,}", "payment secret key"),
    (r"\bwhsec_[A-Za-z0-9+/=]{16,}", "webhook signing secret"),
    (r"\bEAA[A-Za-z0-9]{40,}", "Meta access token"),
    (r"\bghp_[A-Za-z0-9]{30,}", "GitHub token"),
    (r"(postgres(ql)?|mongodb(\+srv)?)://[^:\s/]+:[^@\s]{6,}@", "database URL with a password"),
    (r"cloudinary://[0-9]{6,}:[^@\s]{6,}@", "Cloudinary URL with an API secret"),
]

REAL_DOCUMENT_EXTENSIONS = (".pdf", ".jpg", ".jpeg", ".png", ".heic", ".tiff")


def collect_text(tool_input: dict) -> str:
    parts = [tool_input.get("content", ""), tool_input.get("new_string", "")]
    for edit in tool_input.get("edits", []) or []:
        parts.append(edit.get("new_string", ""))
    return "\n".join(part for part in parts if part)


def block(reason: str) -> int:
    sys.stderr.write(f"Blocked by .claude/hooks/guard-write.py: {reason}\n")
    return 2


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return 0

    tool_input = payload.get("tool_input") or {}
    file_path = tool_input.get("file_path", "")
    if not file_path:
        return 0

    project_dir = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())
    relative = os.path.relpath(file_path, project_dir).replace(os.sep, "/")
    name = os.path.basename(file_path)

    if re.fullmatch(r"\.env(\..+)?", name) and name != ".env.example":
        return block("Env files hold secrets and are never written by agents. Add the variable name to .env.example instead.")

    if re.search(r"(^|/)(secrets|credentials)(/|\.)", relative, flags=re.IGNORECASE):
        return block("This path looks like a credentials file.")

    is_migration = re.search(r"(^|/)(migrations|drizzle)/.+\.sql$", relative)
    if is_migration and os.path.exists(file_path):
        return block("Applied migrations are never edited. Create a new migration with the db-migration skill.")

    in_fixtures = re.search(r"(^|/)(fixtures|__fixtures__|test-data|evals)/", relative)
    if in_fixtures and name.lower().endswith(REAL_DOCUMENT_EXTENSIONS) and "synthetic" not in relative.lower():
        return block(
            "Document fixtures must be synthetic and live under a path containing 'synthetic'. "
            "Real student documents never enter the repository."
        )

    text = collect_text(tool_input)
    for pattern, label in SECRET_PATTERNS:
        if re.search(pattern, text):
            return block(f"The content contains what looks like a {label}. Use an environment variable.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
