const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const app = require(path.join(ROOT, 'docs', 'app.js'));

function readExample(name) {
  return fs.readFileSync(path.join(ROOT, 'examples', name), 'utf8');
}

function parseExample(name) {
  return app.parseGedcom(readExample(name));
}

function exampleExists(name) {
  return fs.existsSync(path.join(ROOT, 'examples', name));
}

function assertValidSyntax(...files) {
  for (const file of files) {
    const r = spawnSync(process.execPath, ['--check', file], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, `${file}: ${r.stderr || r.stdout}`);
  }
}

module.exports = { ROOT, app, readExample, parseExample, exampleExists, assertValidSyntax };
