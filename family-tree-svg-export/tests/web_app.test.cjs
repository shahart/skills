const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const app = require(path.join(ROOT, 'docs', 'app.js'));

function readExample(name) {
  return fs.readFileSync(path.join(ROOT, 'examples', name), 'utf8');
}

test('docs/app.js has valid syntax', () => {
  const r = spawnSync(process.execPath, ['--check', path.join(ROOT, 'docs', 'app.js')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('web renderer smoke matches demo', () => {
  const { people, families } = app.parseGedcom(readExample('demo-family.ged'));
  const summary = app.validateGedcom(people, families);
  const res = app.buildValidatedSvg(people, families, 'The Morgan-Reed family', 'Alex Morgan', false);

  assert.deepEqual(summary, { people: 14, families: 5, relationships: 8, warnings: [] });
  assert.deepEqual(res.validation, { people: 14, relationships: 5, sibling_groups: 2 });
  assert.deepEqual(res.omitted, []);
  assert.equal(res.built.peopleCount, 14);
  assert.equal(res.built.familyCount, 5);
  assert.equal(res.built.minLevel, -1);
  assert.equal(res.built.maxLevel, 2);
  assert.match(res.built.svg, /^<svg[\s>]/);
  assert.match(res.built.svg.trim(), /<\/svg>$/);
});

test('web renderer omits conflicting family for uncle-niece case', () => {
  const { people, families } = app.parseGedcom(readExample('uncle-niece-marriage.ged'));
  const res = app.buildValidatedSvg(people, families, 'Uncle-niece marriage demo', null, true);

  assert.deepEqual(res.omitted, ['@F1@']);
  assert.equal(res.validation.people, 8);
  assert.equal(Object.keys(res.active).length, 3);
  assert.ok(res.validation.relationships >= 2);
});

test('web renderer fails fast on cross-row childless marriage case', () => {
  const { people, families } = app.parseGedcom(readExample('demo-cameron-marries-alex.ged'));
  assert.throws(
    () => app.buildValidatedSvg(people, families, 'Demo', null, false),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /cannot be laid out|childless-marriage markers do not match/);
      return true;
    },
  );
});
