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
    rules: {
      // Renderer scripts share one global scope across files (classic scripts),
      // so "unused here" often just means "used in another file".
      'no-unused-vars': 'off'
    }
  }
];
