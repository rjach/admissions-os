# Modules

One folder per business area (`students`, `documents`, `applications`, ...). None exist yet.

Each module has:

```
modules/<name>/
  index.ts          the only file other modules may import; exports `routes` and the public functions
  <name>.routes.ts  routes, declared with tenantRoute or publicRoute
  <name>.service.ts business rules; takes the tenant client as an argument
  <name>.schema.ts  Zod schemas for input and output (shared ones live in @aos/shared)
  *.test.ts         unit tests beside the code
```

Rules: `.claude/rules/backend.md`. Start a module with the `api-endpoint` skill.
