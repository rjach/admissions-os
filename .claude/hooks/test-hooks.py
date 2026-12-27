#!/usr/bin/env python3
"""Self-test for the guard hooks. Run after changing a hook:

    python3 .claude/hooks/test-hooks.py

Each case feeds a sample tool call to the hook and checks the exit code
(2 means blocked). Kept as a file so the samples never appear in a shell
command, where the Bash guard would match them. Samples that look like
secrets are assembled from parts so this file passes the write guard.
"""
import json
import os
import subprocess
import sys
import tempfile

HOOKS = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(os.path.dirname(HOOKS))
BLOCK, ALLOW = 2, 0

BASH_CASES = [
    ("pnpm install", ALLOW),
    ("pnpm add zod@4 fastify", ALLOW),
    ("pnpm --filter @aos/web add -D vitest", ALLOW),
    ("pnpm add @tanstack/react-query", ALLOW),
    ("pnpm add zod 2>&1 | tail -3", ALLOW),
    ("pnpm --filter @aos/api add @aos/shared@workspace:*", ALLOW),
    ("pnpm add zod 2>&1 && pnpm add axios 2>&1", BLOCK),
    ("pnpm -w add -D prettier", ALLOW),
    ("pnpm -w add -D left-pad", BLOCK),
    ("pnpm exec shadcn add button", ALLOW),
    ("echo 'run pnpm dev, then add an illustration'", ALLOW),
    ("printf 'pnpm check\\nthen add a test for it\\n'", ALLOW),
    ("pnpm add axios", BLOCK),
    ("pnpm --filter @aos/web add -D vitest moment", BLOCK),
    ("npm i lodash", BLOCK),
    ("pnpm exec prisma db push", ALLOW),
    ("prisma db push --accept-data-loss", BLOCK),
    ("prisma migrate dev", BLOCK),
    ("docker compose up -d mongo", ALLOW),
    ("docker compose down -v", BLOCK),
    ("git push --force origin feature", BLOCK),
    ("cat apps/api/.env", BLOCK),
    ("cat .env.example", ALLOW),
    ("ls -la", ALLOW),
]

URL_WITH_PASSWORD = "mongodb://" + "admin" + ":" + "sample-password" + "@db:27017/x"
URL_WITHOUT_PASSWORD = "mongodb://localhost:27017/x"

WRITE_CASES = [
    ({"file_path": f"{PROJECT}/apps/api/.env", "content": "X=1"}, BLOCK),
    ({"file_path": f"{PROJECT}/.env.example", "content": "DATABASE_URL="}, ALLOW),
    ({"file_path": f"{PROJECT}/a.ts", "content": f"const u = '{URL_WITH_PASSWORD}'"}, BLOCK),
    ({"file_path": f"{PROJECT}/a.ts", "content": f"const u = '{URL_WITHOUT_PASSWORD}'"}, ALLOW),
]


def run(hook: str, tool_input: dict) -> int:
    result = subprocess.run(
        [sys.executable, os.path.join(HOOKS, hook)],
        input=json.dumps({"tool_input": tool_input}),
        capture_output=True,
        text=True,
        env={**os.environ, "CLAUDE_PROJECT_DIR": PROJECT},
        check=False,
    )
    return result.returncode


CLEAN = 0
REPORTED = 2
SMALL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 12h16"/></svg>'

# (path inside a throwaway project, file content, expected exit code of check-edit.py)
EDIT_CASES = [
    ("apps/api/src/modules/students/service.ts", "export const pageSize = 25;\n", CLEAN),
    ("apps/api/src/modules/students/service.ts", "import { PrismaClient } from '@prisma/client';\n", REPORTED),
    ("apps/api/src/platform/db/database.ts", "import { PrismaClient } from '@prisma/client';\n", CLEAN),
    ("apps/api/src/modules/files/service.ts", "import { v2 } from 'cloudinary';\n", REPORTED),
    ("apps/api/src/platform/storage/cloudinary-storage.ts", "import { v2 } from 'cloudinary';\n", CLEAN),
    ("apps/api/src/modules/students/service.ts", "const rows = await db.student.findRaw({});\n", REPORTED),
    ("apps/api/src/modules/students/routes.ts", "app.get('/students', handler);\n", REPORTED),
    ("apps/api/src/modules/students/routes.ts", "const where = { orgId: body.orgId };\n", REPORTED),
    ("apps/api/src/modules/students/schemas.ts", "const Input = z.strictObject({ orgId: z.string() });\n", REPORTED),
    ("apps/api/src/modules/students/service.ts", "const port = process.env.PORT;\n", REPORTED),
    ("apps/api/src/config/env.ts", " * @param source - normally process.env\n", CLEAN),
    ("apps/api/src/server.ts", "const env = loadEnv(process.env);\n", CLEAN),
    ("apps/api/scripts/seed-dev.ts", "const env = loadEnv(process.env);\n", CLEAN),
    ("apps/api/scripts/admin-create-owner.ts", "const env = loadEnv(process.env);\n", CLEAN),
    ("apps/api/src/scripts/helper.ts", "const port = process.env.PORT;\n", REPORTED),
    ("apps/website/src/config/env.ts", "const parsed = envSchema.parse(process.env);\n", CLEAN),
    ("apps/website/src/app/page.tsx", "const url = process.env.SITE_URL;\n", REPORTED),
    ("apps/api/src/modules/students/service.ts", "const value: any = input;\n", REPORTED),
    ("apps/api/src/modules/students/service.ts", "const label = 'Visa ' + 'guaranteed';\n", REPORTED),
    ("apps/api/src/modules/students/service.test.ts", "it.only('refuses', () => {});\n", CLEAN),
    ("apps/web/src/routes/students.tsx", "const response = await fetch('/api/students');\n", REPORTED),
    ("apps/web/src/lib/api-client.ts", "const response = await fetch(url, init);\n", CLEAN),
    ("packages/ui/vite/service-worker.js", "const response = await fetch(request);\n", CLEAN),
    ("packages/ui/vite/plugin.js", "const response = await fetch(request);\n", REPORTED),
    ("apps/web/src/routes/students.tsx", "import { z } from 'zod';\n", REPORTED),
    ("apps/web/src/routes/students.tsx", "import * as z from 'zod/mini';\n", CLEAN),
    ("apps/web/src/routes/students.tsx", "import axios from 'axios';\n", REPORTED),
    ("apps/web/src/routes/students.tsx", "localStorage.setItem('token', token);\n", REPORTED),
    ("apps/website/src/lib/theme.ts", "window.localStorage.setItem(THEME_STORAGE_KEY, theme);\n", CLEAN),
    ("apps/website/src/components/demo-form.tsx", "localStorage.setItem('draft', email);\n", REPORTED),
    ("apps/web/src/components/badge.tsx", "const tone = '#ff0000';\n", REPORTED),
    ("apps/web/src/components/badge.tsx", "export const tone = 'text-muted-foreground';\n", CLEAN),
    ("apps/web/src/icons/arrow.svg", SMALL_ICON, CLEAN),
    ("apps/web/src/icons/arrow.svg", SMALL_ICON.replace("currentColor", "black"), REPORTED),
    ("apps/web/src/icons/arrow.svg", SMALL_ICON.replace("<path", "<script/><path"), REPORTED),
    ("apps/web/src/illustrations/empty.svg", SMALL_ICON.replace("<svg ", '<svg width="24" '), REPORTED),
    ("docs/notes.md", "Never write 'guaranteed visa'.\n", CLEAN),
]


def run_edit_check(relative: str, content: str) -> int:
    with tempfile.TemporaryDirectory() as project:
        file_path = os.path.join(project, relative)
        os.makedirs(os.path.dirname(file_path), exist_ok=True)
        with open(file_path, "w", encoding="utf-8") as handle:
            handle.write(content)
        result = subprocess.run(
            [sys.executable, os.path.join(HOOKS, "check-edit.py")],
            input=json.dumps({"tool_input": {"file_path": file_path}}),
            capture_output=True,
            text=True,
            env={**os.environ, "CLAUDE_PROJECT_DIR": project},
            check=False,
        )
    return result.returncode


def main() -> int:
    failures = 0
    for relative, content, expected in EDIT_CASES:
        actual = run_edit_check(relative, content)
        if actual != expected:
            failures += 1
            print(f"FAIL check-edit: expected {expected}, got {actual}: {relative}: {content.strip()[:70]}")
    for command, expected in BASH_CASES:
        actual = run("guard-bash.py", {"command": command})
        if actual != expected:
            failures += 1
            print(f"FAIL guard-bash: expected {expected}, got {actual}: {command}")
    for tool_input, expected in WRITE_CASES:
        actual = run("guard-write.py", tool_input)
        if actual != expected:
            failures += 1
            print(f"FAIL guard-write: expected {expected}, got {actual}: {tool_input['file_path']}")
    total = len(BASH_CASES) + len(WRITE_CASES) + len(EDIT_CASES)
    print(f"{total - failures}/{total} hook cases passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
