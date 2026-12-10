import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ConfigurationError,
  DEVELOPMENT_COOKIE_SECRET,
  DEVELOPMENT_DODO_WEBHOOK_SECRET,
  DEVELOPMENT_ENCRYPTION_KEY,
  DEVELOPMENT_WHATSAPP_APP_SECRET,
  SYNTHETIC_SELLER,
  loadAiEnv,
  loadEnv,
} from './env';

const SYNTHETIC_SECRET = 'x'.repeat(32);
const SYNTHETIC_ENCRYPTION_KEY = randomBytes(32).toString('base64');

const validEnv = {
  DATABASE_URL: 'mongodb://localhost:27017/test',
  WEB_ORIGIN: 'http://localhost:5173',
  COOKIE_SECRET: SYNTHETIC_SECRET,
  AUTH_ENCRYPTION_KEY: SYNTHETIC_ENCRYPTION_KEY,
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

  it('throws a configuration error, the one error whose message start-up prints', () => {
    expect(() => loadEnv({ ...validEnv, WEB_ORIGIN: 'not a url' })).toThrow(ConfigurationError);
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

  it('reads the encryption key as 32 bytes', () => {
    expect(loadEnv(validEnv).AUTH_ENCRYPTION_KEY).toHaveLength(32);
  });

  it.each([
    ['missing', undefined],
    ['16 bytes', randomBytes(16).toString('base64')],
    ['not base64', 'not a key'],
  ])('refuses an encryption key that is %s without printing it', (_case, value) => {
    try {
      loadEnv({ ...validEnv, AUTH_ENCRYPTION_KEY: value });
      expect.unreachable('loadEnv should have thrown');
    } catch (error) {
      expect(String(error)).toContain('AUTH_ENCRYPTION_KEY');
      if (value) expect(String(error)).not.toContain(value);
    }
  });

  it('turns the password breach check on by default', () => {
    expect(loadEnv(validEnv).PASSWORD_BREACH_CHECK).toBe('on');
  });

  it('lets the breach check be switched off', () => {
    expect(loadEnv({ ...validEnv, PASSWORD_BREACH_CHECK: 'off' }).PASSWORD_BREACH_CHECK).toBe(
      'off',
    );
  });

  const production = {
    ...validEnv,
    NODE_ENV: 'production',
    CLOUDINARY_CLOUD_NAME: 'synthetic',
    CLOUDINARY_API_KEY: 'synthetic',
    CLOUDINARY_API_SECRET: 'synthetic',
    TRUST_PROXY_HOPS: '1',
    CLAMAV_HOST: 'clamav',
    CLAMAV_PORT: '3310',
    JOB_WORKERS: 'on',
  };

  describe('WhatsApp', () => {
    const metaSettings = {
      WHATSAPP_MODE: 'meta',
      WHATSAPP_APP_ID: '1000000000000001',
      WHATSAPP_APP_SECRET: 'synthetic-app-secret-0000',
      WHATSAPP_CONFIG_ID: '2000000000000002',
      WHATSAPP_GRAPH_VERSION: 'v23.0',
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify-token-0000',
      WHATSAPP_TOKEN_KEY: randomBytes(32).toString('base64'),
      PUBLIC_API_ORIGIN: 'https://api.synthetic.invalid',
    };

    it('uses the fake with its placeholders by default outside production', () => {
      const env = loadEnv(validEnv);
      expect(env.WHATSAPP_MODE).toBe('fake');
      expect(env.WHATSAPP_APP_SECRET).toBe(DEVELOPMENT_WHATSAPP_APP_SECRET);
      expect(env.WHATSAPP_TOKEN_KEY).toHaveLength(32);
    });

    it('leaves WhatsApp off by default in production', () => {
      const env = loadEnv(production);
      expect(env.WHATSAPP_MODE).toBe('off');
      expect(env.WHATSAPP_APP_SECRET).toBeUndefined();
    });

    it('refuses the fake in production', () => {
      expect(() => loadEnv({ ...production, WHATSAPP_MODE: 'fake' })).toThrow(
        /WHATSAPP_MODE: The WhatsApp fake is for development only/,
      );
    });

    it.each(Object.keys(metaSettings).filter((key) => key !== 'WHATSAPP_MODE'))(
      'stops start-up in meta mode without %s',
      (key) => {
        const settings = Object.fromEntries(
          Object.entries({ ...production, ...metaSettings }).filter(([name]) => name !== key),
        );
        expect(() => loadEnv(settings)).toThrow(new RegExp(`${key}: Required when WHATSAPP_MODE`));
      },
    );

    it('refuses the fake’s app secret placeholder in production', () => {
      expect(() =>
        loadEnv({
          ...production,
          ...metaSettings,
          WHATSAPP_APP_SECRET: DEVELOPMENT_WHATSAPP_APP_SECRET,
        }),
      ).toThrow(/WHATSAPP_APP_SECRET: Is the public development placeholder/);
    });

    it('accepts meta mode with every key in production', () => {
      expect(loadEnv({ ...production, ...metaSettings }).WHATSAPP_MODE).toBe('meta');
    });

    it('rejects a token key that is not 32 bytes without printing it', () => {
      const shortKey = randomBytes(16).toString('base64');
      try {
        loadEnv({ ...validEnv, WHATSAPP_TOKEN_KEY: shortKey });
        expect.unreachable('loadEnv should have thrown');
      } catch (error) {
        expect(String(error)).toContain('WHATSAPP_TOKEN_KEY');
        expect(String(error)).not.toContain(shortKey);
      }
    });
  });

  describe('Dodo', () => {
    const liveSettings = {
      DODO_MODE: 'live',
      DODO_API_KEY: 'synthetic-dodo-api-key',
      DODO_WEBHOOK_SECRET: `whsec_${randomBytes(24).toString('base64')}`,
    };

    it('uses the fake with its placeholder secret by default outside production', () => {
      const env = loadEnv(validEnv);
      expect(env.DODO_MODE).toBe('fake');
      expect(env.DODO_WEBHOOK_SECRET?.length).toBeGreaterThanOrEqual(16);
    });

    it('leaves Dodo off by default in production', () => {
      const env = loadEnv(production);
      expect(env.DODO_MODE).toBe('off');
      expect(env.DODO_WEBHOOK_SECRET).toBeUndefined();
    });

    it('refuses the fake in production', () => {
      expect(() => loadEnv({ ...production, DODO_MODE: 'fake' })).toThrow(
        /DODO_MODE: The Dodo fake is for development only/,
      );
    });

    it.each(['DODO_API_KEY', 'DODO_WEBHOOK_SECRET'])(
      'stops start-up in live mode without %s',
      (key) => {
        const settings = Object.fromEntries(
          Object.entries({ ...production, ...liveSettings }).filter(([name]) => name !== key),
        );
        expect(() => loadEnv(settings)).toThrow(new RegExp(`${key}: Required when DODO_MODE`));
      },
    );

    it('refuses the fake’s webhook secret in production', () => {
      expect(() =>
        loadEnv({
          ...production,
          ...liveSettings,
          DODO_WEBHOOK_SECRET: DEVELOPMENT_DODO_WEBHOOK_SECRET,
        }),
      ).toThrow(/DODO_WEBHOOK_SECRET: Is the public development placeholder/);
    });

    it('rejects a webhook secret without the whsec_ prefix, without printing it', () => {
      const bare = randomBytes(24).toString('base64');
      try {
        loadEnv({ ...validEnv, DODO_WEBHOOK_SECRET: bare });
        expect.unreachable('loadEnv should have thrown');
      } catch (error) {
        expect(String(error)).toContain('DODO_WEBHOOK_SECRET');
        expect(String(error)).not.toContain(bare);
      }
    });

    it('accepts live mode with both keys in production', () => {
      expect(loadEnv({ ...production, ...liveSettings }).DODO_MODE).toBe('live');
    });
  });

  describe('our seller details', () => {
    it('uses the synthetic seller outside production when nothing is set', () => {
      const env = loadEnv(validEnv);
      expect(env.PLATFORM_SELLER_NAME).toBe(SYNTHETIC_SELLER.PLATFORM_SELLER_NAME);
      expect(env.PLATFORM_SELLER_PAN).toBe(SYNTHETIC_SELLER.PLATFORM_SELLER_PAN);
    });

    it('leaves them unset in production, so issuing is refused', () => {
      const env = loadEnv(production);
      expect(env.PLATFORM_SELLER_NAME).toBeUndefined();
      expect(env.PLATFORM_SELLER_ADDRESS).toBeUndefined();
    });

    it('refuses the synthetic seller in production', () => {
      expect(() =>
        loadEnv({ ...production, PLATFORM_SELLER_PAN: SYNTHETIC_SELLER.PLATFORM_SELLER_PAN }),
      ).toThrow(/PLATFORM_SELLER_PAN: Is the public development placeholder/);
    });
    it('refuses the synthetic bank account in production', () => {
      expect(() =>
        loadEnv({
          ...production,
          PLATFORM_SELLER_BANK_ACCOUNT_NUMBER: SYNTHETIC_SELLER.PLATFORM_SELLER_BANK_ACCOUNT_NUMBER,
        }),
      ).toThrow(/PLATFORM_SELLER_BANK_ACCOUNT_NUMBER: Is the public development placeholder/);
    });

    it('uses a synthetic bank account and approves invoicing outside production', () => {
      const env = loadEnv(validEnv);
      expect(env.PLATFORM_SELLER_BANK_ACCOUNT_NUMBER).toBe(
        SYNTHETIC_SELLER.PLATFORM_SELLER_BANK_ACCOUNT_NUMBER,
      );
      expect(env.PLATFORM_INVOICING_APPROVED).toBe('yes');
    });

    it('leaves invoicing unapproved in production until the setting is made', () => {
      expect(loadEnv(production).PLATFORM_INVOICING_APPROVED).toBeUndefined();
      expect(
        loadEnv({ ...production, PLATFORM_INVOICING_APPROVED: 'yes' }).PLATFORM_INVOICING_APPROVED,
      ).toBe('yes');
    });

    it('refuses any approval value but yes', () => {
      expect(() => loadEnv({ ...validEnv, PLATFORM_INVOICING_APPROVED: 'true' })).toThrow(
        /PLATFORM_INVOICING_APPROVED/,
      );
    });

    it('defaults the payment term to 15 days and bounds it', () => {
      expect(loadEnv(validEnv).PLATFORM_INVOICE_PAYMENT_DAYS).toBe(15);
      expect(
        loadEnv({ ...validEnv, PLATFORM_INVOICE_PAYMENT_DAYS: '30' }).PLATFORM_INVOICE_PAYMENT_DAYS,
      ).toBe(30);
      expect(() => loadEnv({ ...validEnv, PLATFORM_INVOICE_PAYMENT_DAYS: '0' })).toThrow(
        /PLATFORM_INVOICE_PAYMENT_DAYS/,
      );
    });
  });

  it('accepts real-looking secrets in production', () => {
    expect(loadEnv(production).NODE_ENV).toBe('production');
  });

  it.each([
    ['COOKIE_SECRET', DEVELOPMENT_COOKIE_SECRET],
    ['AUTH_ENCRYPTION_KEY', DEVELOPMENT_ENCRYPTION_KEY],
  ])(
    'refuses the docker-compose placeholder %s in production without printing it',
    (name, value) => {
      try {
        loadEnv({ ...production, [name]: value });
        expect.unreachable('loadEnv should have thrown');
      } catch (error) {
        expect(String(error)).toContain(name);
        expect(String(error)).not.toContain(value);
      }
    },
  );

  it('allows the placeholders in development', () => {
    const env = loadEnv({
      ...validEnv,
      COOKIE_SECRET: DEVELOPMENT_COOKIE_SECRET,
      AUTH_ENCRYPTION_KEY: DEVELOPMENT_ENCRYPTION_KEY,
    });
    expect(env.AUTH_ENCRYPTION_KEY).toHaveLength(32);
  });

  it('runs background jobs in the API process by default outside production', () => {
    expect(loadEnv(validEnv)).toMatchObject({ JOB_WORKERS: 'on', JOB_CONCURRENCY: 2 });
  });

  it('requires the background job switch in production, with no default', () => {
    const withoutJobs: Record<string, string> = { ...production };
    delete withoutJobs.JOB_WORKERS;
    expect(() => loadEnv(withoutJobs)).toThrow(/JOB_WORKERS: Required in production/);
  });

  it('writes portal codes to the development file by default outside production', () => {
    expect(loadEnv(validEnv).PORTAL_CODE_DELIVERY).toBe('file');
  });

  it('has no portal code sender by default in production', () => {
    expect(loadEnv(production).PORTAL_CODE_DELIVERY).toBe('none');
  });

  it('refuses the portal code file in production', () => {
    expect(() => loadEnv({ ...production, PORTAL_CODE_DELIVERY: 'file' })).toThrow(
      /PORTAL_CODE_DELIVERY/,
    );
  });

  it('refuses a portal origin that is not a URL', () => {
    expect(() => loadEnv({ ...validEnv, PORTAL_ORIGIN: 'portal' })).toThrow(/PORTAL_ORIGIN/);
  });

  it.each(['0', '17', 'many'])('refuses %s jobs at once', (concurrency) => {
    expect(() => loadEnv({ ...validEnv, JOB_CONCURRENCY: concurrency })).toThrow(/JOB_CONCURRENCY/);
  });

  it('trusts one proxy hop by default', () => {
    expect(loadEnv(validEnv).TRUST_PROXY_HOPS).toBe(1);
  });

  it('requires the number of proxy hops in production, with no default', () => {
    const withoutHops: Record<string, string> = { ...production };
    delete withoutHops.TRUST_PROXY_HOPS;
    expect(() => loadEnv(withoutHops)).toThrow(/TRUST_PROXY_HOPS: Required in production/);
  });

  it('accepts zero proxy hops in production, for an API reached directly', () => {
    expect(loadEnv({ ...production, TRUST_PROXY_HOPS: '0' }).TRUST_PROXY_HOPS).toBe(0);
  });

  it('refuses a negative number of proxy hops', () => {
    expect(() => loadEnv({ ...validEnv, TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('requires the malware scanner in production', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow(/CLAMAV_HOST/);
  });

  it('does not require the malware scanner in development', () => {
    expect(loadEnv(validEnv).CLAMAV_HOST).toBeUndefined();
  });

  it('reads the scanner port as a number', () => {
    expect(loadEnv({ ...validEnv, CLAMAV_HOST: 'clamav', CLAMAV_PORT: '3310' }).CLAMAV_PORT).toBe(
      3310,
    );
  });

  it.each(['0', '65536', 'clamd'])('refuses the scanner port %s', (port) => {
    expect(() => loadEnv({ ...validEnv, CLAMAV_PORT: port })).toThrow(/CLAMAV_PORT/);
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
