import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLOBAL_MODELS } from '../../platform/db/tenant-scope';
import {
  EXPORT_EXCLUDED_FIELDS,
  EXPORT_EXCLUDED_MODELS,
  EXPORT_MODELS,
  omittedFieldsOf,
} from './export-manifest';

/**
 * Reads the schema itself, so a tenant model or a secret, sealed or hashed
 * field added later fails here until the export manifest accounts for it.
 */

interface SchemaField {
  name: string;
  classification: string;
}

function readSchemaModels(): Map<string, SchemaField[]> {
  const schema = readFileSync(new URL('../../../prisma/schema.prisma', import.meta.url), 'utf8');
  const models = new Map<string, SchemaField[]>();
  for (const block of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const [, model = '', body = ''] = block;
    const fields: SchemaField[] = [];
    let comment = '';
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (line.startsWith('///')) {
        comment += ` ${line}`;
        continue;
      }
      const field = /^(\w+)\s+\S+/.exec(line);
      if (field?.[1] && !line.startsWith('@@')) {
        const classification = /classification:\s*(\w+)/.exec(comment)?.[1] ?? '';
        fields.push({ name: field[1], classification });
      }
      comment = '';
    }
    models.set(model, fields);
  }
  return models;
}

const schemaModels = readSchemaModels();
const tenantModels = [...schemaModels.keys()].filter((model) => !GLOBAL_MODELS.has(model));

/** A field that must never leave in an export: secret by class, or sealed or hashed by name. */
const mustBeExcluded = (field: SchemaField) =>
  field.classification === 'secret' || /(?:Sealed|Hash)$/.test(field.name);

describe('the export manifest', () => {
  it('finds the tenant models in the schema', () => {
    expect(tenantModels.length).toBeGreaterThan(50);
  });

  it('exports or excludes, with a reason, every tenant model', () => {
    const accounted = new Set([...EXPORT_MODELS, ...Object.keys(EXPORT_EXCLUDED_MODELS)]);
    expect(tenantModels.filter((model) => !accounted.has(model))).toEqual([]);
  });

  it('never exports a global model, which holds no tenant data or another tenant’s', () => {
    expect(EXPORT_MODELS.filter((model) => GLOBAL_MODELS.has(model))).toEqual([]);
  });

  it('names only models that exist, each once', () => {
    for (const model of [...EXPORT_MODELS, ...Object.keys(EXPORT_EXCLUDED_MODELS)]) {
      expect(schemaModels.has(model), model).toBe(true);
    }
    expect(new Set(EXPORT_MODELS).size).toBe(EXPORT_MODELS.length);
    expect(EXPORT_MODELS.filter((model) => model in EXPORT_EXCLUDED_MODELS)).toEqual([]);
  });

  it('leaves out every secret, sealed or hashed field of an exported model', () => {
    const missing = EXPORT_MODELS.flatMap((model) =>
      (schemaModels.get(model) ?? [])
        .filter(mustBeExcluded)
        .filter((field) => !(field.name in (EXPORT_EXCLUDED_FIELDS[model] ?? {})))
        .map((field) => `${model}.${field.name}`),
    );
    expect(missing).toEqual([]);
  });

  it('lists only excluded fields that exist, so the database accepts the omit', () => {
    for (const [model, fields] of Object.entries(EXPORT_EXCLUDED_FIELDS)) {
      const names = new Set((schemaModels.get(model) ?? []).map((field) => field.name));
      for (const field of Object.keys(fields))
        expect(names.has(field), `${model}.${field}`).toBe(true);
    }
  });

  it('never leaves out orgId or id, which the reader pages and checks by', () => {
    for (const model of EXPORT_MODELS) {
      expect(omittedFieldsOf(model)).not.toHaveProperty('id');
      expect(omittedFieldsOf(model)).not.toHaveProperty('orgId');
    }
  });

  it('gives Prisma’s omit shape for a model with exclusions', () => {
    expect(omittedFieldsOf('Student')).toEqual({
      dateOfBirthSealed: true,
      passportNumberSealed: true,
    });
    expect(omittedFieldsOf('Branch')).toEqual({});
  });
});
