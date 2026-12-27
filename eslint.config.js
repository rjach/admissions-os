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

/** What every module is refused: the database clients, sign-in internals and choosing an organisation. */
const modulePatterns = [
  {
    group: ['**/platform/db/database'],
    allowTypeImports: true,
    message:
      'Modules never create or hold a database client. Use the tenant client and directory a handler receives.',
  },
  {
    group: ['**/platform/auth/staff-auth'],
    allowTypeImports: true,
    message: 'Modules never call sign-in code directly. Use the operations routes.ts passes in.',
  },
  {
    group: ['**/platform/auth/organisation-scope'],
    allowTypeImports: true,
    message:
      'Modules never choose which organisation to work in. The route pipeline sets it from the session.',
  },
  {
    group: ['**/platform/context'],
    importNames: ['runWithContext'],
    message:
      'Modules never set the request context, which holds the organisation. Read it with currentContext().',
  },
];

/**
 * Admin modules also never act inside a tenant. The only tenant write the
 * portal makes goes through platform/provisioning, which checks the tenant has
 * no members yet.
 */
const adminModulePatterns = [
  ...modulePatterns,
  {
    group: ['**/platform/context'],
    allowTypeImports: true,
    message: 'Admin modules never set or read a tenant context. Use platform/provisioning.',
  },
  {
    group: ['**/platform/audit/audit'],
    importNames: ['supportActor', 'recordSupportAuditIn', 'recordSupportAudit'],
    message: 'Admin modules never write as Admissions OS support inside a tenant.',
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
    // the dev seed, the admin bootstrap, the plan loader, and the evaluation command line.
    files: [
      'apps/api/src/server.ts',
      'apps/api/src/test/integration-setup.ts',
      'apps/api/src/test/clamav-setup.ts',
      'apps/api/scripts/seed-dev.ts',
      'apps/api/scripts/admin-create-owner.ts',
      'apps/api/scripts/load-plans.ts',
      'apps/api/src/modules/ai/evals/cli.ts',
    ],
    // Only the environment is allowed here; Math.random stays banned.
    rules: { 'no-restricted-properties': ['error', mathRandomBan] },
  },

  {
    // Modules reach global models only through the directory a handler receives.
    // Sessions and credentials stay inside platform/auth.
    files: ['apps/api/src/modules/**/*.ts'],
    ignores: TEST_FILES,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: apiBoundaries,
          patterns: modulePatterns,
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='global']",
          message:
            'Modules never use the global client. Use the directory, or an operation from platform/auth.',
        },
      ],
    },
  },

  {
    // The offline evaluation runner sets its own synthetic organisation, as a script does
    // (multi-tenancy rule 10). Every other module boundary still applies.
    files: ['apps/api/src/modules/ai/evals/**/*.ts'],
    ignores: TEST_FILES,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: apiBoundaries,
          patterns: modulePatterns.filter(
            (pattern) => !pattern.importNames?.includes('runWithContext'),
          ),
        },
      ],
    },
  },

  {
    files: ['apps/api/src/modules/admin-*/**/*.ts'],
    ignores: TEST_FILES,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: apiBoundaries, patterns: adminModulePatterns },
      ],
    },
  },

  // ---------- Web and shared ----------
  {
    files: [
      'apps/web/**/*.{ts,tsx}',
      'apps/admin/**/*.{ts,tsx}',
      'apps/portal/**/*.{ts,tsx}',
      'packages/ui/**/*.{ts,tsx}',
      'packages/shared/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { paths: webBanned }],
    },
  },
  {
    files: [
      'apps/web/**/*.{ts,tsx}',
      'apps/admin/**/*.{ts,tsx}',
      'apps/portal/**/*.{ts,tsx}',
      'packages/ui/**/*.{ts,tsx}',
    ],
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
        {
          selector: 'JSXOpeningElement[name.name="select"]',
          message:
            'No native select. Use Select or Combobox from @aos/ui (see the ui-craft skill).',
        },
        {
          selector:
            'JSXOpeningElement[name.name="input"] > JSXAttribute[name.name="type"][value.value=/^(date|datetime-local|month|week|time|checkbox|radio)$/]',
          message:
            'No native date, checkbox or radio input. Use DatePicker, Checkbox, CheckboxGroup, Switch or SegmentedControl from @aos/ui.',
        },
        {
          // Founder, 13 December 2026: every text field shows a placeholder (ui-craft, Controls).
          selector:
            'JSXOpeningElement[name.name=/^(Input|Textarea)$/]:not(:has(JSXAttribute[name.name="placeholder"])):not(:has(JSXSpreadAttribute)):not(:has(JSXAttribute[name.name="type"][value.value=/^(hidden|file)$/])):not(:has(JSXAttribute[name.name="readOnly"]))',
          message:
            'A text field needs a placeholder: an example in the expected form, or a short prompt of what to write. Never the label again (ui-craft skill).',
        },
        {
          // Founder, 13 December 2026: a field's message goes away the moment the field is fixed,
          // not on the next submit. Errors kept in state go stale; useLiveErrors works them out again.
          selector:
            'VariableDeclarator[id.type="ArrayPattern"][id.elements.0.name=/^(?!show)(error|errors|\\w+Error|\\w+Errors)$/][init.callee.name="useState"]',
          message:
            'Keep field errors with useLiveErrors from @aos/ui, not useState, so a message clears as soon as its field is fixed (ui-craft skill).',
        },
        {
          // A raw field skips the placeholder rule above and the shared look (QA B-013, 13 December 2026).
          // File pickers stay native; the design system's own Input and Textarea pass their props by spread.
          selector:
            'JSXOpeningElement[name.name=/^(input|textarea)$/]:not(:has(JSXAttribute[name.name="type"][value.value="file"])):not(:has(JSXSpreadAttribute))',
          message: 'Use Input or Textarea from @aos/ui, not a raw <input> or <textarea>.',
        },
        {
          // An unpositioned scroll area lets absolute children (sr-only text, the hidden control behind a
          // choice) escape it, widening the page or leaving blank space to scroll into (learning log, 13 December 2026).
          selector:
            ':matches(JSXAttribute[name.name="className"] > Literal, CallExpression[callee.name="cn"] > Literal)[value=/overflow(-[xy])?-(auto|scroll)/]:not([value=/(^|\\s)(relative|absolute|fixed|sticky)(\\s|$)/])',
          message:
            'A scroll container must be positioned: add `relative`, or use DialogBody inside a dialog (ui-craft skill).',
        },
        {
          // Founder, 14 December 2026: a long document name printed over the review pane. A `1fr` track is
          // minmax(auto, 1fr): text that does not wrap widens it past its share. minmax(0,1fr) lets it truncate.
          selector: 'Literal[value=/grid-cols-\\[([^\\]]*_)?1fr/]',
          message:
            'Write a grid track as minmax(0,1fr), not 1fr, so a long name cannot widen its column (ui-craft skill).',
        },
      ],
    },
  },
  {
    files: [
      'apps/web/src/lib/api-client.ts',
      'apps/admin/src/lib/api-client.ts',
      'apps/portal/src/lib/api-client.ts',
    ],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: [
      'apps/web/src/**/*.{ts,tsx}',
      'apps/admin/src/**/*.{ts,tsx}',
      'apps/portal/src/**/*.{ts,tsx}',
      'packages/ui/src/**/*.{ts,tsx}',
    ],
    ignores: [
      'apps/web/src/lib/api-client.ts',
      'apps/admin/src/lib/api-client.ts',
      'apps/portal/src/lib/api-client.ts',
      // Appearance preferences only: no personal data (founder's approval, 6 December 2026).
      'packages/ui/src/preferences/store.ts',
      ...TEST_FILES,
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Call the API through apiRequest() in lib/api-client.ts.' },
        { name: 'localStorage', message: 'No tokens or personal data in browser storage.' },
        { name: 'sessionStorage', message: 'No tokens or personal data in browser storage.' },
        {
          name: 'XMLHttpRequest',
          message:
            'Call the API through apiRequest(). Files go to storage through lib/storage-upload.ts only.',
        },
      ],
    },
  },
  {
    // The one place a file is sent to storage, with upload progress, which fetch cannot report.
    files: ['apps/web/src/lib/storage-upload.ts', 'apps/portal/src/lib/storage-upload.ts'],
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
  {
    // Runs in the page before first paint, served by the Vite plugin beside it.
    files: ['packages/ui/vite/appearance-boot.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Runs as the apps' service worker, served by installableApp beside it.
    files: ['packages/ui/vite/service-worker.js'],
    languageOptions: { globals: globals.serviceworker },
  },
);
