import { describe, expect, it } from 'vitest';
import { assertLocalDatabase } from './local-database';

describe('assertLocalDatabase', () => {
  it.each([
    'mongodb://localhost:27017/aos?replicaSet=rs0',
    'mongodb://127.0.0.1:27017/aos',
    'mongodb://mongo:27017/aos?replicaSet=rs0',
  ])('allows %s', (url) => {
    expect(() => {
      assertLocalDatabase(url);
    }).not.toThrow();
  });

  it.each([
    'mongodb+srv://cluster0.synthetic.invalid/aos',
    'mongodb://db.synthetic.invalid:27017/aos',
    'mongodb://localhost.synthetic.invalid:27017/aos',
    'mongodb://localhost:27017,db.synthetic.invalid:27017/aos',
    'not a url',
  ])('refuses %s without printing it', (url) => {
    try {
      assertLocalDatabase(url);
      expect.unreachable('assertLocalDatabase should have thrown');
    } catch (error) {
      expect(String(error)).toContain('DATABASE_URL');
      expect(String(error)).not.toContain('synthetic.invalid');
    }
  });
});
