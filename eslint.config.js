module.exports = [
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: {
      'no-unreachable': 'error',
      'no-duplicate-case': 'error',
      'no-dupe-args': 'error',
      'no-dupe-keys': 'error',
      'no-constant-condition': 'error',
      'valid-typeof': 'error',
      'no-self-assign': 'error',
      'no-async-promise-executor': 'error',
      'no-fallthrough': 'error',
      'no-unexpected-multiline': 'error',
      'no-redeclare': 'error',
      'no-unsafe-finally': 'error',
      'no-loss-of-precision': 'error',
    },
  },
];
