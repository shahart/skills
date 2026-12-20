const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, app } = require('./web_app.helpers.cjs');

const SCRIPTS = ['js/core.js', 'js/gedcom.js', 'js/layout.js', 'js/svg_renderer.js', 'js/ui.js', 'app.js'];

test('index.html loads the split scripts in dependency order', () => {
  const html = fs.readFileSync(path.join(ROOT, 'docs', 'index.html'), 'utf8');
  const loaded = [...html.matchAll(/<script src="\.\/(.+?)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(loaded, SCRIPTS);
});

test('browser scripts expose the same API as the CommonJS entrypoint', () => {
  const sandbox = { console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of SCRIPTS) {
    const code = fs.readFileSync(path.join(ROOT, 'docs', file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }
  const browserApi = sandbox.FamilyTree;
  assert.ok(browserApi);
  for (const name of ['parseGedcom', 'validateGedcom', 'computeLayout', 'buildSvg', 'validateSvg', 'buildValidatedSvg', 'birthSortKey', 'initUI']) {
    assert.equal(typeof browserApi[name], typeof app[name], name);
  }
  const { people, families } = browserApi.parseGedcom(fs.readFileSync(path.join(ROOT, 'examples', 'demo-family.ged'), 'utf8'));
  const res = browserApi.buildValidatedSvg(people, families, 'Demo', 'Alex Morgan', false);
  assert.equal(res.built.peopleCount, 14);
  assert.deepEqual(JSON.parse(JSON.stringify(res.validation)), { people: 14, relationships: 5, sibling_groups: 2 });
});
