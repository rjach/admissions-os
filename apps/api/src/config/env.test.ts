import { describe, expect, it } from 'vitest';
import { loadAiEnv, loadEnv } from './env';

const SYNTHETIC_SECRET = 'x'.repeat(32);

const validEnv = {
  DATABASE_URL: 'mongodb://localhost:27017/test',
  WEB_ORIGIN: 'http://localhost:5173',
  COOKIE_SECRET: SYNTHETIC_SECRET,
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv(validEnv);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
  });

  it('names the missing variable', () => {
    expect(() => loadEnv({ ...validEnv, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it('treats a blank value as missing', () => {
    expect(() => loadEnv({ ...validEnv, COOKIE_SECRET: '' })).toThrow(/COOKIE_SECRET/);
  });

  it('rejects a short cookie secret without printing it', () => {
    const shortSecret = 'short-secret';
    try {
      loadEnv({ ...validEnv, COOKIE_SECRET: shortSecret });
      expect.unreachable('loadEnv should have thrown');
    } catch (error) {
      expect(String(error)).toContain('COOKIE_SECRET');
      expect(String(error)).not.toContain(shortSecret);
    }
  });

  it('requires storage settings in production', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow(/CLOUDINARY_CLOUD_NAME/);
  });

  it('does not require storage settings in development', () => {
    expect(loadEnv(validEnv).CLOUDINARY_API_KEY).toBeUndefined();
  });

  it('turns AI off when no API key is set', () => {
    expect(loadEnv(validEnv).ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('requires a monthly AI budget when an API key is set', () => {
    expect(() => loadEnv({ ...validEnv, ANTHROPIC_API_KEY: 'synthetic-key' })).toThrow(
      /AI_MONTHLY_BUDGET_MINOR_UNITS/,
    );
  });

  it('reads the list of disabled AI purposes', () => {
    const env = loadEnv({
      ...validEnv,
      AI_DISABLED_PURPOSES: ' rules.refusal_probe , other.purpose,',
    });
    expect(env.AI_DISABLED_PURPOSES).toEqual(['rules.refusal_probe', 'other.purpose']);
  });
});

describe('loadAiEnv', () => {
  it('reads the AI settings without the server settings', () => {
    expect(loadAiEnv({})).toEqual({
      AI_MODEL_FAST: 'claude-haiku-5-5',
      AI_MODEL_STRONG: 'claude-opus-5-5',
      AI_DISABLED_PURPOSES: [],
    });
  });

  it('rejects a negative budget', () => {
    expect(() => loadAiEnv({ AI_MONTHLY_BUDGET_MINOR_UNITS: '-1' })).toThrow(
      /AI_MONTHLY_BUDGET_MINOR_UNITS/,
    );
  });
});
