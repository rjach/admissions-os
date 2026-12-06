// The website's lint rules: the repository's rules plus the website's own boundaries.
// ESLint reads the nearest config to each file, so this one replaces the root config here.

import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import rootConfig from '../../eslint.config.js';

export default [
  ...rootConfig,
  { ignores: ['dist/**', 'next-env.d.ts'] },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@aos/*'],
              message:
                'The website is independent of the staff app, admin app and shared packages (founder, 6 December 2026).',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Read configuration through src/config/env.ts only.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'Never render text as HTML.',
        },
        {
          selector: 'JSXAttribute[name.name="style"]',
          message: 'No inline styles: the Content-Security-Policy blocks them. Use a class.',
        },
      ],
    },
  },
  {
    // The Open Graph renderer lays out with style objects. It draws a PNG, not a page.
    files: ['src/app/og/**'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['src/config/env.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
];
