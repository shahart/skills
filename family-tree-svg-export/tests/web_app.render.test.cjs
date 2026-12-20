const test = require('node:test');
const assert = require('node:assert/strict');
const { app, parseExample } = require('./web_app.helpers.cjs');

test('web renderer smoke matches demo', () => {
  const { people, families } = parseExample('demo-family.ged');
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

test('root name matching ignores spacing, slashes, and Hebrew vowel marks', () => {
  const people = {
    '@I1@': {name: 'אֲשֶׁר עִידָן'},
    '@I2@': {name: 'Alex Morgan / Cohen'},
  };
  assert.equal(app.resolveRootPerson(people, 'אשרעידן'), '@I1@');
  assert.equal(app.resolveRootPerson(people, ' אשר   עידן '), '@I1@');
  assert.equal(app.resolveRootPerson(people, 'alex morgan cohen'), '@I2@');
  assert.equal(app.resolveRootPerson(people, 'no such person'), null);
});

test('matched root name highlights its card in the SVG', () => {
  const {people, families} = parseExample('demo-family.ged');
  const res = app.buildValidatedSvg(people, families, 'Demo', 'Alex Morgan', false);

  assert.equal(res.built.rootMatched, true);
  assert.equal(res.built.rootId, '@I3@');
  assert.match(res.built.svg, /<rect\b[^>]*data-person-ref="@I3@"[^>]*data-root="true"[^>]*>/);
  assert.equal((res.built.svg.match(/data-root="true"/g) || []).length, 1);
  assert.match(res.built.svg, /ROOT<\/text>/);
});

test('unmatched root name falls back without highlighting a card', () => {
  const {people, families} = parseExample('demo-family.ged');
  const res = app.buildValidatedSvg(people, families, 'Demo', 'אשר עידן', false);

  assert.equal(res.built.rootMatched, false);
  assert.ok(res.built.rootId);
  assert.doesNotMatch(res.built.svg, /data-root="true"/);
});
