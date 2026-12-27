import { readFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { GLOBAL_MODELS, TENANT_FIELD } from './tenant-scope';

/**
 * Checks the schema itself against the tenancy rules, so a model added without
 * `orgId`, or with an index another tenant could collide with, fails here
 * before it reaches review.
 */

const models = Prisma.dmmf.datamodel.models;
const tenantModels = models.filter((model) => !GLOBAL_MODELS.has(model.name));

interface DeclaredIndex {
  model: string;
  fields: string[];
}

/**
 * Reads `@@index` and `@@unique` lines from the schema file. Prisma's generated
 * metadata does not list plain indexes, so the file is the only complete source.
 */
function readDeclaredIndexes(): DeclaredIndex[] {
  const schema = readFileSync(new URL('../../../prisma/schema.prisma', import.meta.url), 'utf8');
  const declared: DeclaredIndex[] = [];
  for (const block of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const [, model = '', body = ''] = block;
    for (const index of body.matchAll(/@@(?:index|unique)\(\[([^\]]+)\]/g)) {
      const fields = (index[1] ?? '').split(',').map((field) => field.trim());
      declared.push({ model, fields });
    }
  }
  return declared;
}

const indexes = readDeclaredIndexes();

describe('schema tenancy rules', () => {
  it('finds the models', () => {
    expect(models.length).toBeGreaterThan(0);
    expect(tenantModels.length).toBeGreaterThan(0);
  });

  it('every model is either global or carries orgId', () => {
    for (const model of models) {
      const hasTenantField = model.fields.some((field) => field.name === TENANT_FIELD);
      const isGlobal = GLOBAL_MODELS.has(model.name);
      expect(hasTenantField !== isGlobal, `${model.name}: must have orgId or be global`).toBe(true);
    }
  });

  it('keeps tenant email outbox data tenant-scoped and platform email rows global', () => {
    expect(GLOBAL_MODELS.has('EmailOutbox')).toBe(false);
    expect(GLOBAL_MODELS.has('PlatformEmailOutbox')).toBe(true);
    expect(GLOBAL_MODELS.has('ResendWebhookReceipt')).toBe(true);
  });

  it('orgId is a required ObjectId on every tenant model', () => {
    for (const model of tenantModels) {
      const field = model.fields.find((candidate) => candidate.name === TENANT_FIELD);
      expect(field?.isRequired, `${model.name}.orgId must be required`).toBe(true);
      expect(field?.type, `${model.name}.orgId must be a String`).toBe('String');
    }
  });

  it('every global model name refers to a real model', () => {
    const names = new Set(models.map((model) => model.name));
    for (const name of GLOBAL_MODELS) {
      expect(names.has(name), `${name} is listed as global but does not exist`).toBe(true);
    }
  });

  it('no tenant model has a single-field unique constraint', () => {
    for (const model of tenantModels) {
      const uniqueFields = model.fields.filter((field) => field.isUnique && !field.isId);
      expect(
        uniqueFields.map((field) => field.name),
        `${model.name}: unique constraints must include orgId`,
      ).toEqual([]);
    }
  });

  it('every index and unique constraint on a tenant model starts with orgId', () => {
    const tenantNames = new Set(tenantModels.map((model) => model.name));
    const tenantIndexes = indexes.filter((index) => tenantNames.has(index.model));
    expect(tenantIndexes.length).toBeGreaterThan(0);
    for (const index of tenantIndexes) {
      expect(index.fields[0], `${index.model}: an index must start with orgId`).toBe(TENANT_FIELD);
    }
  });

  it('every tenant model has at least one index starting with orgId', () => {
    for (const model of tenantModels) {
      const hasTenantIndex = indexes.some(
        (index) => index.model === model.name && index.fields[0] === TENANT_FIELD,
      );
      expect(hasTenantIndex, `${model.name}: needs an index starting with orgId`).toBe(true);
    }
  });
});
