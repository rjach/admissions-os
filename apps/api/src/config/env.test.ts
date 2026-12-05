import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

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
});
