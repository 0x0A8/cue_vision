import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Architecture boundaries (docs/SPEC.md §3). engine is pure; game depends on engine;
 * vision on engine; data on engine + game; ui on everything; synth on engine + vision.
 */
const ELEMENTS = [
  { type: 'engine', pattern: 'src/engine' },
  { type: 'game', pattern: 'src/game' },
  { type: 'vision', pattern: 'src/vision' },
  { type: 'data', pattern: 'src/data' },
  { type: 'ui', pattern: 'src/ui' },
  { type: 'synth', pattern: 'tools/synth' },
];

const allow = (from, to) => ({
  from: { element: { type: from } },
  allow: { to: { element: { types: to } } },
});

export default tseslint.config(
  {
    ignores: [
      'dist',
      'dev-dist',
      'coverage',
      'public/vendor',
      'node_modules',
      'tools/synth/output',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: globals.node,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    languageOptions: { globals: globals.browser },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Zustand store actions are arrow functions declared with method syntax in interfaces.
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'tools/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': ELEMENTS,
      'boundaries/include': ['src/**/*', 'tools/**/*'],
      'import/resolver': { node: { extensions: ['.ts', '.tsx', '.js'] } },
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            allow('engine', ['engine']),
            allow('game', ['game', 'engine']),
            allow('vision', ['vision', 'engine']),
            allow('data', ['data', 'engine', 'game']),
            allow('ui', ['ui', 'engine', 'game', 'vision', 'data']),
            allow('synth', ['synth', 'engine', 'vision']),
          ],
        },
      ],
    },
  },
  {
    // The engine and game layers must stay pure: no browser globals at all.
    files: ['src/engine/**/*.ts', 'src/game/**/*.ts'],
    ignores: ['**/*.test.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'self', 'localStorage'],
    },
  },
);
