import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../src/doctor.js';
import { install } from '../src/install.js';
import { FAKE } from './fixtures.js';

const CLI = resolve(fileURLToPath(import.meta.url), '../../src/cli.js');
const tmp = () => mkdtempSync(join(tmpdir(), 'hushout-doctor-'));
const levelOf = (checks: { level: string; message: string }[], re: RegExp) => checks.find((c) => re.test(c.message))?.level;

describe('doctor', () => {
  it('reports a missing installation but still self-tests the hook', () => {
    const home = tmp();
    const checks = runDoctor({ cwd: tmp(), home, env: {}, cli: CLI });
    assert.equal(levelOf(checks, /not installed/), 'fail');
    assert.equal(levelOf(checks, /self-test/), 'ok');
  });

  it('accepts a current `hushout install` and names known secrets without their values', () => {
    const home = tmp();
    const cwd = tmp();
    install(join(home, '.claude', 'settings.json'), `"${process.execPath.replace(/\\/g, '/')}" "${CLI.replace(/\\/g, '/')}" hook`);
    writeFileSync(join(cwd, '.env'), `WEBHOOK_SECRET=${FAKE.custom}\n`);
    const checks = runDoctor({ cwd, home, env: {}, cli: CLI });
    assert.equal(levelOf(checks, /hooks installed/), 'ok');
    assert.ok(!checks.some((c) => c.level === 'fail'), JSON.stringify(checks));
    const known = checks.find((c) => /known by exact match/.test(c.message))!;
    assert.match(known.message, /WEBHOOK_SECRET/);
    assert.ok(!JSON.stringify(checks).includes(FAKE.custom));
  });

  it('flags stale paths, missing events and disableAllHooks', () => {
    const home = tmp();
    mkdirSync(join(home, '.claude'));
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      JSON.stringify({
        disableAllHooks: true,
        hooks: { PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: '"/gone/node" "/gone/hushout/dist/src/cli.js" hook' }] }] },
      }),
    );
    const checks = runDoctor({ cwd: tmp(), home, env: {}, cli: CLI });
    assert.equal(levelOf(checks, /disableAllHooks/), 'fail');
    assert.equal(levelOf(checks, /no longer exists/), 'fail');
    assert.equal(levelOf(checks, /missing PostToolUseFailure, PreToolUse/), 'warn');
  });

  it('recognises the enabled plugin', () => {
    const home = tmp();
    mkdirSync(join(home, '.claude'));
    writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'hushout@hushout': true } }));
    assert.equal(levelOf(runDoctor({ cwd: tmp(), home, env: {}, cli: CLI }), /plugin enabled/), 'ok');
  });
});
