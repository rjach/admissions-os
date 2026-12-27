#!/usr/bin/env python3
"""PostToolUse hook for Write, Edit and MultiEdit.

Reads the edited file and reports breaches of project rules back to the agent
(exit code 2 sends the message; the edit itself has already happened).
Checks apply to application code and country packs, not to docs.

ESLint enforces most of these too. This hook reports them at the moment of the
edit, and covers the few things a linter cannot see (wording, country figures,
SVG files).
"""
import json
import os
import re
import sys

CODE_ROOTS = ("apps/", "packages/")
CODE_EXTENSIONS = (".ts", ".tsx", ".js", ".jsx", ".mjs")
PACK_EXTENSIONS = (".yaml", ".yml", ".json")
MAX_REPORTED = 20
MAX_ICON_BYTES = 1024
MAX_ILLUSTRATION_BYTES = 2560

# Text we never ship to users. See .claude/rules/claims-and-wording.md
FORBIDDEN_WORDING = [
    (r"\bguarantee[ds]?\b", "guarantee wording"),
    (r"\b(success|approval)\s+(rate|chance|probability|score)\b", "visa outcome prediction"),
    (r"\bchances?\s+of\s+(approval|getting|a\s+visa)\b", "visa outcome prediction"),
    (r"\b100%\s+visa\b", "guarantee wording"),
    (r"\b(fake|forged|fraudulent)\s+document", "accusation wording; findings must be neutral observations"),
]

# Applies to all application code.
CODE_RULES = [
    (r"\bconsole\.(log|debug|info|warn|error)\(", "Use the application logger (API) or remove the statement (web). No console."),
    (r"@ts-ignore|@ts-nocheck", "Do not silence the type checker. Fix the type."),
    (r":\s*any\b|\bas\s+any\b|<any>", "No `any`. Use a real type or `unknown` with narrowing."),
    (r"\bdangerouslySetInnerHTML\b", "Never render text as HTML."),
    (r"\bMath\.random\(\)", "Not for tokens or IDs. Use node:crypto."),
    (r"\bparseFloat\([^)]*(amount|price|fee|commission)", "Money is integer minor units. No floats."),
    (r"\b29[,_]?710\b|\b10[,_]?394\b|\b87[,_]?856\b|\b2[,_]?500[,_]?000\b", "This looks like a country figure. Read it from a country pack."),
    (r"\.(skip|only)\(", "Do not skip or isolate tests."),
    (r"eslint-disable", "Do not disable a lint rule. Go through the allowed module instead."),
]

# The entry points that read the environment, the same list as eslint.config.js:
# the server, the integration test set-up (a test path), the API scripts, the eval runner (an eval path).
# The website is a separate Next.js app; its one config reader is the only place it reads env.
ENV_ENTRY_POINTS = ("apps/api/src/server.ts", "apps/api/scripts/", "apps/website/src/config/env.ts")

# Appearance preferences are the one thing kept in browser storage: per device, never personal
# data (founder decision, 6 December 2026). One module writes them; the boot script reads them.
# The website cannot import that module, so its light or dark choice has one file of its own
# (founder decision, 11 December 2026).
APPEARANCE_STORAGE = (
    "packages/ui/src/preferences/store.ts",
    "packages/ui/vite/appearance-boot.js",
    "apps/website/src/lib/theme.ts",
)

# (pattern, path fragment or fragments where it is allowed, message)
BOUNDARY_RULES = [
    (r"\b(localStorage|sessionStorage)\b", APPEARANCE_STORAGE, "No tokens or personal data in browser storage. Appearance preferences go through packages/ui/src/preferences/store.ts."),
    (r"from\s+['\"]@prisma/client['\"]", "platform/db", "Only platform/db may import the Prisma client. Use the tenant `db` your handler receives."),
    (r"\bnew\s+PrismaClient\b", "platform/db/database.ts", "Only platform/db/database.ts creates database clients."),
    (r"\$runCommandRaw|\bfindRaw\b|\baggregateRaw\b|\$queryRaw", "platform/db/database.ts", "Raw database commands bypass tenant scoping."),
    (r"from\s+['\"]cloudinary['\"]", "platform/storage", "Only platform/storage may talk to Cloudinary. Use DocumentStorage."),
    (r"from\s+['\"]pino['\"]", "platform/logger", "Only platform/logger configures logging."),
    (r"^(?!\s*(\*|//)).*\bprocess\.env\b", ENV_ENTRY_POINTS, "Read configuration through loadEnv() in config/env.ts."),
    (r"from\s+['\"]@anthropic-ai/sdk['\"]", "modules/ai", "Only modules/ai may call the model provider."),
    (r"graph\.facebook\.com", "modules/messaging", "Only modules/messaging may call Meta."),
    (r"\bapp\.(get|post|put|patch|delete|route)\(", "platform/http", "Declare routes with tenantRoute or publicRoute."),
    (r"\borgId\s*:\s*(body|query|params|request|input)\b", "platform/", "The organisation comes from the session, never from request input."),
]

API_ONLY_RULES = [
    (r"\borgId\s*:\s*z\.", "Do not accept `orgId` in an input schema. It comes from the session."),
]

WEB_ONLY_RULES = [
    (r"from\s+['\"]zod['\"]", "Use 'zod/mini' in the web app. Full zod is too heavy for the first load."),
    (r"\bfetch\(", "Call the API through apiRequest() in lib/api-client.ts."),
    (r"<svg[\s>]", "Do not paste SVG markup into a component. Put the file in src/icons or src/illustrations."),
    (r"style=\{\{", "No inline style objects. Use Tailwind classes and design tokens."),
    (r"(#[0-9a-fA-F]{6}\b|\brgb\(|\bhsl\()", "No raw colours. Use the design tokens in src/styles/app.css."),
    (r"\buseEffect\([^)]*\bfetch|\buseEffect\(\s*\(\)\s*=>\s*\{\s*apiRequest", "Never load data in an effect. Use a TanStack Query."),
    (r"from\s+['\"](axios|moment|lodash|date-fns|dayjs|@mui/[^'\"]+|antd|styled-components|@emotion/[^'\"]+|redux|zustand|jotai|swr)['\"]", "This package is not allowed. See .claude/rules/dependencies.md."),
]

# The service worker runs outside the page and re-fetches only the app's own static files;
# it skips /api/ entirely, so apiRequest does not apply to it.
WEB_FETCH_ALLOWED = ("apps/web/src/lib/api-client.ts", "packages/ui/vite/service-worker.js")


def is_test_file(relative: str) -> bool:
    return bool(re.search(r"\.(test|spec)\.[tj]sx?$|/__tests__/|/test/|/evals/", relative))


def check_code(relative: str, lines: list) -> list:
    problems = []
    in_web = relative.startswith(("apps/web/", "apps/admin/", "packages/ui/"))
    in_api = relative.startswith("apps/api/")
    for number, line in enumerate(lines, start=1):
        for pattern, message in CODE_RULES:
            if re.search(pattern, line):
                problems.append(f"{relative}:{number}: {message}")
        for pattern, allowed, message in BOUNDARY_RULES:
            allowed_in = (allowed,) if isinstance(allowed, str) else allowed
            if not any(fragment in relative for fragment in allowed_in) and re.search(pattern, line):
                problems.append(f"{relative}:{number}: {message}")
        if in_api:
            for pattern, message in API_ONLY_RULES:
                if re.search(pattern, line):
                    problems.append(f"{relative}:{number}: {message}")
        if in_web and relative not in WEB_FETCH_ALLOWED:
            for pattern, message in WEB_ONLY_RULES:
                if re.search(pattern, line):
                    problems.append(f"{relative}:{number}: {message}")
    return problems


def check_wording(relative: str, lines: list) -> list:
    problems = []
    for number, line in enumerate(lines, start=1):
        for pattern, label in FORBIDDEN_WORDING:
            if re.search(pattern, line, flags=re.IGNORECASE):
                problems.append(f"{relative}:{number}: Forbidden wording ({label}).")
    return problems


def check_svg(relative: str, text: str) -> list:
    """Icons and illustrations are inlined into the page, so they are checked like code."""
    problems = []
    is_icon = "/icons/" in relative
    limit = MAX_ICON_BYTES if is_icon else MAX_ILLUSTRATION_BYTES
    size = len(text.encode("utf-8"))
    if size > limit:
        problems.append(f"{relative}: {size} bytes; the limit is {limit}. Simplify the paths.")
    if re.search(r"<script|\son\w+\s*=|javascript:|<foreignObject|xlink:href\s*=\s*['\"]http|<image\b", text, flags=re.IGNORECASE):
        problems.append(f"{relative}: scripts, event handlers, external references and embedded images are not allowed in SVG files.")
    if re.search(r"<svg[^>]*\s(width|height)=", text):
        problems.append(f"{relative}: remove fixed width and height from <svg>; size it with classes.")
    if "viewBox" not in text:
        problems.append(f"{relative}: <svg> needs a viewBox.")
    if is_icon and "currentColor" not in text:
        problems.append(f"{relative}: icons use currentColor so they take the text colour.")
    if re.search(r"<text\b", text):
        problems.append(f"{relative}: no text inside SVG files; it cannot be translated.")
    return problems


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except json.JSONDecodeError:
        return 0

    file_path = (payload.get("tool_input") or {}).get("file_path", "")
    if not file_path or not os.path.isfile(file_path):
        return 0

    project_dir = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())
    relative = os.path.relpath(file_path, project_dir).replace(os.sep, "/")
    if "/node_modules/" in relative or "/dist/" in relative or relative.endswith(".gen.ts"):
        return 0

    in_code_root = relative.startswith(CODE_ROOTS)
    is_code = in_code_root and relative.endswith(CODE_EXTENSIONS)
    is_pack = relative.startswith("packs/") and relative.endswith(PACK_EXTENSIONS)
    is_svg = relative.startswith("apps/web/src/") and relative.endswith(".svg")
    if not (is_code or is_pack or is_svg):
        return 0

    try:
        with open(file_path, encoding="utf-8") as handle:
            text = handle.read()
    except (OSError, UnicodeDecodeError):
        return 0
    lines = text.splitlines()

    problems = []
    if is_svg:
        problems += check_svg(relative, text)
    elif is_test_file(relative):
        # Tests may name banned things in order to prove they are refused.
        return 0
    else:
        problems += check_wording(relative, lines)
        if is_code:
            problems += check_code(relative, lines)

    if not problems:
        return 0

    sys.stderr.write(
        "Project rule check (.claude/hooks/check-edit.py) found issues in the file you just edited:\n"
        + "\n".join(f"  - {problem}" for problem in problems[:MAX_REPORTED])
        + "\nFix these before continuing. See .claude/rules/.\n"
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
