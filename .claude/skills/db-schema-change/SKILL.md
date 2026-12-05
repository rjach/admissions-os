---
name: db-schema-change
description: Change the database schema safely - a new Prisma model, field, index or unique constraint on MongoDB, and any data backfill. Use for every change to apps/api/prisma/schema.prisma.
---

# Change the database schema

MongoDB through Prisma has no migration files and no row-level security. The schema file is the record of intent, `prisma db push` syncs indexes, and the tenant guard in `platform/db` is the isolation. Read `.claude/rules/multi-tenancy.md` first.

## 1. Design

- Find the entity in `docs/04-data-model.md`. If it is not there, write it there first.
- Tenant data or global? Almost everything is tenant data. A global model holds nothing belonging to a consultancy, and needs the founder's approval to be listed in `GLOBAL_MODELS`.

## 2. Write the model

```prisma
model Thing {
  id        String   @id @default(auto()) @map("_id") @db.ObjectId
  orgId     String   @db.ObjectId
  /// classification: personal
  name      String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([orgId, createdAt])
  @@map("things")
}
```

- `orgId` required on every tenant model.
- Every `@@index` and `@@unique` starts with `orgId`. No single-field `@unique`.
- One index per query the feature runs: filter fields first, then the sort field. Create it with the query, not "in case".
- Each field holding personal or sensitive data has a `/// classification:` comment (`personal`, `sensitive`, `secret`), and its name goes into `SENSITIVE_FIELDS` in `platform/logger.ts`.
- Money is an `Int` in minor units with a currency field beside it. Dates from documents keep the original string and calendar.
- Avoid relations from global models to tenant models. Prefer storing IDs and loading through the tenant client.

## 3. Check the rules

`pnpm db:generate`, then `pnpm --filter @aos/api test`. `schema-rules.test.ts` must pass without being edited.

## 4. Existing data

MongoDB does not rewrite existing documents when the schema changes.

- A new optional field: nothing to do.
- A new required field, a renamed field or a changed type: write a backfill as a reviewed script that goes through the tenant client one organisation at a time, is safe to run twice, and logs counts, never values. Make the field optional first, backfill, then make it required in a second change.
- A new unique index on existing data: check for duplicates first; the push fails if any exist.
- Removing a field or a model: stop and ask the founder. Regulated records are removed only by the retention service.

## 5. Apply

`pnpm db:up` then `pnpm db:push` against the local database. Never with the flags that accept data loss or reset the database; the hook blocks them. Applying to any shared or production database is done by the founder.

## 6. Retention

A new record type gets a line in the retention table in `docs/04-data-model.md` in the same change.

## 7. Review

Ask `security-reviewer`. Report the model, its classification, its indexes and the query each serves, and how existing data is handled.
