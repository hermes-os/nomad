import { ADONIS_IGNORE_LIST, RULES_LIST, configApp } from '@adonisjs/eslint-config'
import pluginQuery from '@tanstack/eslint-plugin-query'

// The frontend names hooks and helpers in camelCase and components and contexts in PascalCase.
const FRONTEND_FILE_NAMES = [
  'error',
  { cases: { snakeCase: true, camelCase: true, pascalCase: true } },
]

export default configApp(
  // The frontend build output, which `eslint .` would otherwise lint as JavaScript.
  { name: 'Nomad build output', ignores: ['public/assets/**'] },
  // The preset checks only .ts files. Give the React components and pages the same rules.
  {
    name: 'Nomad React files',
    files: ['**/*.tsx'],
    ignores: ADONIS_IGNORE_LIST,
    rules: { ...RULES_LIST, '@unicorn/filename-case': FRONTEND_FILE_NAMES },
  },
  {
    name: 'Nomad frontend file names',
    files: ['inertia/**/*.ts'],
    rules: { '@unicorn/filename-case': FRONTEND_FILE_NAMES },
  },
  ...pluginQuery.configs['flat/recommended']
)
