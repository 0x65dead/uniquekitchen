/**
 * ESLint flat configuration for Next.js 16 and ESLint 9.
 *
 * Next.js 16 exposes native flat-config presets. Importing those presets
 * directly avoids routing circular plugin objects through FlatCompat, which
 * can crash ESLint before it checks the project's source.
 *
 * The additional rules below enforce this codebase's own architectural
 * invariants — the ones a reviewer would otherwise have to remember on every
 * pull request.
 */

import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  {
    ignores: [
      // Every Next.js output directory, not just the default one. A build can
      // be pointed elsewhere with NEXT_DIST_DIR (see next.config.ts) so that a
      // verification build cannot clobber a running server's chunks, and the
      // resulting `.next-e2e` / `.next-dev*` trees are generated bundles. Left
      // unignored they contribute thousands of errors from code nobody wrote,
      // which is enough noise to hide a real one in source.
      '.next*/**',
      // The cPanel packaging output (deploy/cpanel/build-cpanel.sh): two
      // assembled standalone builds, i.e. generated bundles plus copies of
      // source the task scripts need. Same reasoning as the `.next*` trees
      // above — linting it reports errors against code nobody wrote here.
      'dist-cpanel/**',
      'node_modules/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
      // Timestamped snapshots an earlier fix session left at the repository
      // root. They hold copies of source files — including half-applied
      // edits that do not parse — so linting them reports errors against
      // code that is not part of the build.
      '*-backup-*/**',
      '.*-backup-*/**',
      '.*-fix-*/**',
      // Vendored primary-source evidence, not project source. These are
      // dLocal's own published samples, kept byte-for-byte so the record of
      // what the provider actually documents stays checkable. Linting them
      // would invite "fixing" them, which would destroy their only purpose.
      'docs/**',
    ],
  },

  ...nextVitals,
  ...nextTs,

  {
    /**
     * The layering rule, and the reason it is scoped to `src/lib` alone.
     *
     * `src/lib` is the pure, client-safe layer; `src/server` touches the
     * database and reads secrets. A `lib -> server` import would drag a
     * connection pool into a client bundle, so it is an error rather than a
     * convention. The arrow only points one way: `src/app` and `src/server`
     * import `src/lib` freely, and `src/app` must import `src/server` to reach
     * any data at all.
     */
    name: 'uniquekitchen/layering',
    files: ['src/lib/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/server', '@/server/**', '**/server/**'],
              message:
                'src/lib must not import from src/server. lib is the pure, client-safe layer; move the database-touching part into src/server and have that import lib instead.',
            },
          ],
        },
      ],
    },
  },

  {
    /**
     * A `'use server'` module may export only async functions.
     *
     * Next enforces this at *invocation* time, not at build time: a single
     * exported object makes every action in the file throw "A 'use server'
     * file can only export async functions" the first time a form is
     * submitted. Nothing fails until a customer presses a button, and the
     * rendered page looks perfectly healthy until then — which is exactly how
     * a broken Add to cart reaches production. Shared constants and types
     * belong in src/lib, which both the actions and the client can import.
     */
    name: 'uniquekitchen/server-actions',
    files: ['src/app/**/_actions/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[init.type!='ArrowFunctionExpression'][init.type!='FunctionExpression']",
          message:
            "A 'use server' file can only export async functions. Move this value into src/lib and import it from there \u2014 exporting it here breaks every action in the file at runtime.",
        },
      ],
    },
  },

  {
    name: 'uniquekitchen/hygiene',
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      /**
       * Unused variables are an error, not a warning, because a warning in a
       * gate that must pass is indistinguishable from silence. The underscore
       * escape hatch is for genuinely-unused destructuring and catch bindings.
       */
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],

      /**
       * `console.log` on a request path is how card data and API secrets end up
       * in a log aggregator. `warn` and `error` are left alone: a genuine
       * operational failure should be visible.
       */
      'no-console': ['error', { allow: ['warn', 'error'] }],

      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },

  {
    /**
     * `src/lib/config.ts` is the sole reader of process.env — that is the whole
     * point of the module. Everywhere else in src, reaching for the environment
     * directly bypasses the validation, the "is this configured" reporting and
     * the production placeholder check, so it is blocked here.
     */
    name: 'uniquekitchen/config-boundary',
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/config.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message:
            'Read configuration through src/lib/config.ts. It validates the value, decides what a missing one means, and keeps secrets out of client bundles.',
        },
      ],
    },
  },

  {
    /**
     * Tests exist to exercise edge cases and print diagnostics, so the
     * production-path restrictions do not apply to them. The layering rule
     * still does not need relaxing: a test may import both layers.
     */
    name: 'uniquekitchen/tests',
    files: ['tests/**/*.{ts,tsx}', 'scripts/**/*.ts', '*.config.{ts,mts,mjs}'],
    rules: {
      'no-console': 'off',
      'no-restricted-properties': 'off',
      'no-restricted-imports': 'off',
      /*
       * `next/typescript` turns this on globally without an escape hatch, so a
       * deliberately discarded binding — `const { password: _omitted, ...rest }`
       * is the idiomatic way to drop a field — reads as an oversight. Repeat
       * the underscore convention here so it means the same thing in a test as
       * it does in src.
       */
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
];

export default config;
