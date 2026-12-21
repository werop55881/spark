module.exports = [
  { ignores: ['node_modules/**', 'dist/**', 'releases/**', 'build/**'] },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs'
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-redeclare': 'off',
      'no-undef': 'off'
    }
  },
  {
    files: ['renderer/**/*.js', 'preload.js'],
    languageOptions: {
      sourceType: 'script'
    },
    rules: {
      // Renderer scripts share one global scope across files (classic scripts),
      // so only unused locals are meaningful - globals may be used elsewhere.
      'no-unused-vars': ['warn', { vars: 'local', args: 'after-used', caughtErrors: 'none' }]
    }
  }
];
