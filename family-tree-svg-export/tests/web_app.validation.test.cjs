const test = require('node:test');
const assert = require('node:assert/strict');
const { app, parseExample, exampleExists } = require('./web_app.helpers.cjs');

test('web renderer omits conflicting family for uncle-niece case', { skip: !exampleExists('uncle-niece-marriage.ged') && 'optional fixture not checked in' }, () => {
  const { people, families } = parseExample('uncle-niece-marriage.ged');
  const res = app.buildValidatedSvg(people, families, 'Uncle-niece marriage demo', null, true);

  assert.deepEqual(res.omitted, ['@F1@']);
  assert.equal(res.validation.people, 8);
  assert.equal(Object.keys(res.active).length, 3);
  assert.ok(res.validation.relationships >= 2);
});

test('web renderer fails fast on cross-row childless marriage case', { skip: !exampleExists('demo-cameron-marries-alex.ged') && 'optional fixture not checked in' }, () => {
  const { people, families } = parseExample('demo-cameron-marries-alex.ged');
  assert.throws(
    () => app.buildValidatedSvg(people, families, 'Demo', null, false),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /cannot be laid out|childless-marriage markers do not match/);
      return true;
    },
  );
});
