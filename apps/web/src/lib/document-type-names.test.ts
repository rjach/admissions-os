import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_TYPE_NAMES, documentTypeName } from './document-type-names';

// Tests run from apps/web. Under jsdom, import.meta.url is a dev-server path, not a file.
const PACKS_DIRECTORY = join(process.cwd(), '..', '..', 'packs');
const PACK_FILES = ['np', 'au'].map((pack) => join(PACKS_DIRECTORY, pack, 'document-types.json'));

function packNames(): Record<string, string> {
  const entries = PACK_FILES.flatMap((file) => {
    const types = JSON.parse(readFileSync(file, 'utf8')) as { code: string; name_en: string }[];
    return types.map((type) => [type.code, type.name_en] as const);
  });
  return Object.fromEntries(entries);
}

describe('document type names', () => {
  it('match every document type in the country packs', () => {
    expect(DOCUMENT_TYPE_NAMES).toEqual(packNames());
  });

  it('use the name the API sent when it is a real name', () => {
    expect(documentTypeName('np.passport', 'Synthetic passport')).toBe('Synthetic passport');
  });

  it('replace a bare code from the API with the pack’s name', () => {
    expect(documentTypeName('np.bachelor', 'np.bachelor')).toBe(
      "Bachelor's transcript, provisional or degree certificate",
    );
  });

  it('never show an unknown code', () => {
    expect(documentTypeName('xx.unknown', 'xx.unknown')).toBe('A document from the checklist');
  });
});
