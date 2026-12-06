// Lint rules. Several of these are project rules made mechanical: each
// restricted import below is a boundary from .claude/rules/. If a rule here
// blocks you, the fix is to go through the allowed module, not to disable the rule.

import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const TEST_FILES = ['**/*.test.ts', '**/*.test.tsx', '**/test/**'];

/** One vendor SDK, one folder allowed to import it. */
function onlyIn(packageName, allowedFolder, reason) {
  return {
    name: packageName,
    message: `Only ${allowedFolder} may import ${packageName}. ${reason}`,
    allowTypeImports: true,
  };
}

const apiBoundaries = [
  onlyIn(
    '@prisma/client',
    'platform/db',
    'Use the tenant client a route handler receives, so every query is limited to one organisation.',
  ),
  onlyIn('cloudinary', 'platform/storage', 'Use the DocumentStorage interface.'),
  onlyIn('pino', 'platform/logger', 'Use the application logger, which redacts personal data.'),
];

/**
 * A module is imported only through its index.ts (.claude/rules/backend.md). Enforced
 * for modules/ai, whose internals (provider, prices, stores) must not be reached around runAi.
 */
const moduleBoundaries = [
  {
    regex: String.raw`(^|/)modules/ai/(?!index(\.ts)?$)`,
    message: 'Import the AI gateway from modules/ai (its index.ts) only.',
  },
  {
    regex: String.raw`^\.\./(\.\./)*ai/(?!index(\.ts)?$)`,
    message: 'Import the AI gateway from modules/ai (its index.ts) only.',
  },
];

const processEnvBan = {
  object: 'process',
  property: 'env',
  message: 'Read configuration through loadEnv() in config/env.ts, once, at start-up.',
};

const mathRandomBan = {
  object: 'Math',
  property: 'random',
  message: 'Not for IDs or tokens. Use node:crypto.',
};

const webBanned = [
  {
    name: 'zod',
    message: "Import from 'zod/mini'. Full zod adds about 20 kB to the first page load.",
  },
  {
    name: 'lucide-react',
    importNames: ['icons', 'default'],
    message: 'Import icons one by one so only the ones used are shipped.',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/routeTree.gen.ts',
      'review/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-console': 'error',
      eqeqeq: ['error', 'always'],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Numbers in template strings are fine; anything else must be converted on purpose.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },

  // ---------- API ----------
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: apiBoundaries, patterns: moduleBoundaries },
      ],
      'no-restricted-properties': ['error', processEnvBan, mathRandomBan],
    },
  },
  {
    // Inside the AI module its own files import each other directly.
    files: ['apps/api/src/modules/ai/**'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { paths: apiBoundaries }] },
  },
  {
    files: ['apps/api/src/platform/db/**'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
  },
  {
    files: ['apps/api/src/platform/storage/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: apiBoundaries.filter((rule) => rule.name !== 'cloudinary') },
      ],
    },
  },
  {
    files: ['apps/api/src/platform/logger.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: apiBoundaries.filter((rule) => rule.name !== 'pino') },
      ],
    },
  },
  {
    // The entry points that read the environment: the server, the integration test set-up,
    // and the evaluation command line (which needs the AI settings but no server).
    files: [
      'apps/api/src/server.ts',
      'apps/api/src/test/integration-setup.ts',
      'apps/api/src/modules/ai/evals/cli.ts',
    ],
    // Only the environment is allowed here; Math.random stays banned.
    rules: { 'no-restricted-properties': ['error', mathRandomBan] },
  },

  // ---------- Web and shared ----------
  {
    files: ['apps/web/**/*.{ts,tsx}', 'packages/shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { paths: webBanned }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message: 'No tokens or personal data in browser storage. The session is a cookie.',
        },
        { name: 'sessionStorage', message: 'No tokens or personal data in browser storage.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'Never render text as HTML. User and model text is untrusted.',
        },
      ],
    },
  },
  {
    files: ['apps/web/src/lib/api-client.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/lib/api-client.ts', ...TEST_FILES],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Call the API through apiRequest() in lib/api-client.ts.' },
        { name: 'localStorage', message: 'No tokens or personal data in browser storage.' },
        { name: 'sessionStorage', message: 'No tokens or personal data in browser storage.' },
      ],
    },
  },

  // ---------- Tests and scripts ----------
  {
    files: TEST_FILES,
    rules: {
      '@typescript-eslint/no-restricted-imports': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
);
