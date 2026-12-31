import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', '**/.next/**', '**/node_modules/**', '**/next-env.d.ts', 'packages/database/src/generated/**', 'packages/database/generated/**', 'test-results/**', 'playwright-report/**', 'apps/web/public/**', 'storage/**', '**/.next-e2e/**', 'storage-e2e/**', '.e2e-logs/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ['apps/web/**/*.{ts,tsx}', 'packages/ui/**/*.tsx'], plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' } },
  { files: ['**/*.{ts,tsx}'], rules: { 'no-undef': 'off', '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }], '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }] } },
  { files: ['**/*.{mjs,js}'], languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly', fetch: 'readonly', setTimeout: 'readonly' } } },
);
