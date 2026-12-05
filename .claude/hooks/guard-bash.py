#!/usr/bin/env python3
"""PreToolUse hook for Bash.

Blocks shell commands that could destroy data, leak secrets or bypass review.
Exit code 2 blocks the call and returns the message to the agent.
"""
import json
import os
import re
import shlex
import sys

BLOCKED = [
    (r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+(/|~|\$HOME|\.\.?)(\s|$)", "Recursive delete of a root, home or parent directory."),
    (r"\bgit\s+push\b.*(--force|\s-f)\b", "Force push. History on shared branches is audit evidence."),
    (r"\bgit\s+push\b.*\b(main|master)\b", "Direct push to the main branch. Changes go through pull requests."),
    (r"\bgit\s+(commit|push)\b.*--no-verify", "Skipping git hooks. Fix the failing check instead."),
    (r"\bgit\s+add\b.*\.env(\.(?!example)|\s|$)", "Staging an env file. Secrets never enter the repository."),
    (r"\b(drop\s+(database|schema|table)|truncate\s+table)\b", "Destructive SQL. Write a reviewed migration instead."),
    # MongoDB has no migration files: `prisma db push` is the only way to sync
    # the schema, so it is allowed, but never with the flags that drop data.
    (r"\bprisma\s+db\s+push\b.*(--force-reset|--accept-data-loss)", "A schema push that drops data. Ask the founder."),
    (r"\bprisma\s+migrate\b", "Prisma Migrate does not support MongoDB. Use the db-schema-change skill."),
    (r"(db\.dropDatabase|dropCollection|deleteMany\(\s*\{\s*\}\s*\))", "Destructive database command."),
    (r"\b(mongodump|mongorestore|mongoexport)\b", "Database dumps can copy production data. Ask the founder."),
    (r"\bdocker\s+compose\b.*\bdown\b.*(\s-v\b|--volumes)", "Removing volumes deletes the local database. Ask first."),
    (r"\b(cat|less|more|head|tail|bat)\b[^|;&]*\.env(\.(?!example)[a-z]+)?(\s|$)", "Reading an env file. Use .env.example for names."),
    (r"(^|[;&|]\s*)(printenv|env)\s*($|\|)", "Dumping the environment can expose secrets."),
    (r"\bcurl\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b", "Piping a download into a shell."),
    (r"\bvercel\b.*(--prod|\benv\b)", "Production deploys and env changes are done by the founder."),
    (r"\baws\s+s3\s+(rm|rb|sync\b.*--delete)", "Deleting from object storage. Document deletion goes through the retention service."),
    (r"\bpg_dump\b|\bpg_restore\b", "Database dumps can copy production data. Ask the founder."),
    (r"\bDATABASE_URL=\S*prod", "A command pointed at a production database."),
    (r"\bchmod\s+-R\s+777\b", "World-writable permissions."),
]


# The package manager, then only option flags (each with an optional value), then
# the install subcommand, all on one line. Being this strict keeps ordinary prose
# such as "pnpm dev, then add a test" from being read as an install.
INSTALL_COMMAND = re.compile(
    r"\b(?:pnpm|npm|yarn|bun)[ \t]+"
    r"(?:-{1,2}[\w-]+(?:[= \t]+[^\s\-;&|][^\s;&|]*)?[ \t]+)*"
    r"(?:add|install|i)\b([^;&|<>\n]*)"
)
# Packages of this repository's own workspace are not external dependencies.
WORKSPACE_SCOPE = "@aos/"


def allowed_packages() -> set:
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())
    path = os.path.join(project_dir, ".claude", "allowed-deps.json")
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return set()
    return set(data.get("runtime", {})) | set(data.get("development", {}))


def package_name(token: str) -> str:
    """Strip a version suffix: `zod@4` -> `zod`, `@scope/pkg@1` -> `@scope/pkg`."""
    if token.startswith("@"):
        return "@" + token[1:].split("@", 1)[0]
    return token.split("@", 1)[0]


def unapproved_installs(command: str) -> list:
    """Package names in an install command that are not on the allowlist."""
    allowed = allowed_packages()
    if not allowed:
        return []
    found = []
    for match in INSTALL_COMMAND.finditer(command):
        try:
            tokens = shlex.split(match.group(1))
        except ValueError:
            continue
        for token in tokens:
            is_flag = token.startswith("-")
            is_path = "/" in token and not token.startswith("@")
            # A bare number is a file descriptor left over from a redirect such as `2>&1`.
            is_redirect = token.isdigit()
            is_workspace = token.startswith(WORKSPACE_SCOPE)
            if is_flag or is_path or is_redirect or is_workspace:
                continue
            name = package_name(token)
            if name and name not in allowed:
                found.append(name)
    return found


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return 0

    command = (payload.get("tool_input") or {}).get("command", "")
    if not command:
        return 0

    for pattern, reason in BLOCKED:
        if re.search(pattern, command, flags=re.IGNORECASE):
            sys.stderr.write(
                f"Blocked by .claude/hooks/guard-bash.py: {reason}\n"
                "If this is needed, stop and ask the founder. Do not rephrase the command to get around the check.\n"
            )
            return 2

    unapproved = unapproved_installs(command)
    if unapproved:
        sys.stderr.write(
            "Blocked by .claude/hooks/guard-bash.py: not on the dependency allowlist: "
            + ", ".join(sorted(set(unapproved)))
            + ".\nEvery package needs the founder's approval and a reason in .claude/allowed-deps.json first. "
            "See .claude/rules/dependencies.md.\n"
        )
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
