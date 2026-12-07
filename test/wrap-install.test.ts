import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../src/doctor.js';
import { install, uninstall } from '../src/install.js';

const CLI = resolve(fileURLToPath(import.meta.url), '../../src/cli.js');
const tmp = () => mkdtempSync(join(tmpdir(), 'hushout-wrap-'));
const CMD = '"node" "/x/hushout/dist/src/cli.js" hook';
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

describe('install --wrap-secret-commands', () => {
  it('adds a separate Bash PreToolUse group and the setting, and keeps other env values', () => {
    const p = join(tmp(), 'settings.json');
    writeFileSync(p, JSON.stringify({ env: { MY_VAR: 'x' } }));
    install(p, CMD, { wrapSecretCommands: true });
    const s = read(p);
    assert.deepEqual(
      s.hooks.PreToolUse.map((g: { matcher: string }) => g.matcher),
      ['Write|Edit|MultiEdit|NotebookEdit', 'Bash'],
    );
    assert.deepEqual(s.env, { MY_VAR: 'x', HUSHOUT_WRAP_SECRET_COMMANDS: '1' });
  });

  it('a default install adds no Bash hook, so Bash calls pay no extra start-up', () => {
    const p = join(tmp(), 'settings.json');
    install(p, CMD);
    const s = read(p);
    assert.ok(!s.hooks.PreToolUse.some((g: { matcher: string }) => g.matcher.split('|').includes('Bash')));
    assert.equal(s.env, undefined);
  });

  it('re-installing without the flag turns it off; uninstall removes the hooks and the setting only', () => {
    const p = join(tmp(), 'settings.json');
    writeFileSync(p, JSON.stringify({ env: { MY_VAR: 'x' } }));
    install(p, CMD, { wrapSecretCommands: true });
    install(p, CMD);
    assert.deepEqual(read(p).env, { MY_VAR: 'x' });
    assert.equal(read(p).hooks.PreToolUse.length, 1);

    install(p, CMD, { wrapSecretCommands: true });
    assert.equal(uninstall(p), 4);
    assert.deepEqual(read(p), { env: { MY_VAR: 'x' } });
  });
});

describe('doctor and --wrap-secret-commands', () => {
  it('reports the option when fully set up, and warns when half set up', () => {
    const home = tmp();
    const user = join(home, '.claude', 'settings.json');
    install(user, CMD, { wrapSecretCommands: true });
    const ok = runDoctor({ cwd: tmp(), home, env: {}, cli: CLI });
    assert.ok(ok.some((c) => c.level === 'ok' && /wrap-secret-commands is on/.test(c.message)), JSON.stringify(ok));

    const s = read(user);
    delete s.env;
    writeFileSync(user, JSON.stringify(s));
    const half = runDoctor({ cwd: tmp(), home, env: {}, cli: CLI });
    assert.ok(half.some((c) => c.level === 'warn' && /half set up \(the Bash hook without its setting\)/.test(c.message)));
  });
});
