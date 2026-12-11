import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SYNTHETIC } from '../../test/synthetic';
import {
  createFileCodeSender,
  PORTAL_CODE_FILE_NAME,
  portalCodeSenderFor,
} from './portal-code-sender';

const NOW = new Date('2026-12-08T10:00:00.000Z');
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'aos-portal-codes-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('the file code sender', () => {
  it('writes the account, the code and the time, and never the email', async () => {
    const sender = createFileCodeSender(directory, () => NOW);
    await sender.send({
      orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      accountId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      email: SYNTHETIC.email,
      code: '123456',
    });
    const written = await readFile(join(directory, PORTAL_CODE_FILE_NAME), 'utf8');
    expect(JSON.parse(written.trim())).toEqual({
      accountId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      code: '123456',
      at: NOW.toISOString(),
    });
    expect(written).not.toContain(SYNTHETIC.email);
  });
});

describe('portalCodeSenderFor', () => {
  const options = { directory: tmpdir(), clock: () => NOW };

  it('has no sender when delivery is none', () => {
    expect(portalCodeSenderFor('none', { ...options, nodeEnv: 'development' })).toBeNull();
  });

  it('refuses the file sender in production', () => {
    expect(() => portalCodeSenderFor('file', { ...options, nodeEnv: 'production' })).toThrow();
  });

  it('gives the file sender in development', () => {
    expect(portalCodeSenderFor('file', { ...options, nodeEnv: 'development' })).not.toBeNull();
  });
});
