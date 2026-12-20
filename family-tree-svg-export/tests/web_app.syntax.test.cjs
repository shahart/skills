const test = require('node:test');
const path = require('node:path');
const { ROOT, assertValidSyntax } = require('./web_app.helpers.cjs');

test('web scripts have valid syntax', () => {
  assertValidSyntax(
    path.join(ROOT, 'docs', 'app.js'),
    ...['core', 'gedcom', 'layout', 'svg_renderer', 'ui'].map((name) => path.join(ROOT, 'docs', 'js', `${name}.js`)),
  );
});
