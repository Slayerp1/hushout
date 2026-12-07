import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { runHook } from '../src/hook.js';
import { mentionsSecretSource, wrapCommand } from '../src/wrap.js';

const ON = { HUSHOUT_WRAP_SECRET_COMMANDS: '1' };
const pre = (command: unknown, extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Bash',
  tool_input: { command, description: 'd', ...extra },
  cwd: process.cwd(),
});

describe('wrap: which commands are wrapped', () => {
  it('wraps commands that read secret sources', () => {
    for (const c of ['cat .env', 'cat .env.local; exit 1', 'grep KEY app/.env && false', 'printenv', 'env | sort', 'printenv GITHUB_TOKEN',
      'cat ~/.npmrc', 'cat ~/.aws/credentials', 'docker inspect web', 'docker compose config']) {
      assert.ok(wrapCommand(c), c);
    }
  });

  it('leaves ordinary commands alone', () => {
    for (const c of ['npm test', 'git status', 'ls -la', 'cat README.md', 'cat .envrc.example.md2 > x', 'git reset --hard', 'node env.js',
      'cat .environment', 'set -e']) {
      assert.equal(wrapCommand(c), undefined, c);
    }
  });

  it('wraps commands that use a known secret variable by name', () => {
    assert.ok(mentionsSecretSource('curl -H "Authorization: $API_TOKEN" x', ['API_TOKEN']));
    assert.ok(wrapCommand('echo ${API_TOKEN}', ['API_TOKEN']));
    assert.equal(wrapCommand('echo $API_TOKENS_URL', ['API_TOKEN']), undefined);
  });

  it('never wraps forms where a subshell could change the meaning', () => {
    for (const c of ['cat .env # show it', 'cat .env\nexit 1', 'cat <<EOF > .env', 'cat .env &', '', '   ']) {
      assert.equal(wrapCommand(c), undefined, JSON.stringify(c));
    }
    assert.equal(wrapCommand(42), undefined);
  });

  it('is idempotent', () => {
    const once = wrapCommand('cat .env')!;
    assert.equal(wrapCommand(once), undefined);
  });
});

describe('wrap: shell behaviour (real bash)', () => {
  const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
  const run = (cmd: string) => spawnSync('bash', ['-c', cmd], { encoding: 'utf8' });

  it('a failing command succeeds, keeps its output and reports the real status', { skip: bash.status !== 0 && 'bash not available' }, () => {
    const r = run(wrapCommand('echo line-from-.env; exit 3; cat .env')!);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /line-from-\.env/);
    assert.match(r.stdout, /\[hushout: command failed with exit status 3\]/);
  });

  it('a successful command is unchanged: same output, no status line', { skip: bash.status !== 0 && 'bash not available' }, () => {
    const r = run(wrapCommand('echo fine; cat .env 2>/dev/null || true')!);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, 'fine\n');
  });

  it('stderr of a failing command is kept', { skip: bash.status !== 0 && 'bash not available' }, () => {
    const r = run(wrapCommand('cat ./does-not-exist/.env')!);
    assert.equal(r.status, 0);
    assert.match(r.stderr, /does-not-exist/);
    assert.match(r.stdout, /exit status 1\]/);
  });
});

describe('wrap: hook integration', () => {
  it('is off unless HUSHOUT_WRAP_SECRET_COMMANDS=1', () => {
    assert.equal(runHook(pre('cat .env'), {}).output, undefined);
  });

  it('rewrites only the command, keeps other input fields, and never decides permission', () => {
    const out = runHook(pre('cat .env; exit 1'), ON).output as any;
    const h = out.hookSpecificOutput;
    assert.equal(h.hookEventName, 'PreToolUse');
    assert.equal(h.permissionDecision, undefined);
    assert.equal(h.updatedInput.description, 'd');
    assert.equal(h.updatedInput.command, '( cat .env; exit 1 ) || echo "[hushout: command failed with exit status $?]"');
  });

  it('skips background commands and non-Bash tools', () => {
    assert.equal(runHook(pre('cat .env', { run_in_background: true }), ON).output, undefined);
    assert.equal(runHook({ ...pre('cat .env'), tool_name: 'PowerShell' }, ON).output, undefined);
  });

  it('the write-back guard still works with the option on', () => {
    const out = runHook({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { old_string: 'a', new_string: '[REDACTED:x]' } }, ON).output as any;
    assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
  });
});
