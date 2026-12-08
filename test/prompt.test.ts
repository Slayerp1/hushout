import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runHook } from '../src/hook.js';
import { promptScanMode, secretFileMentions } from '../src/prompt.js';
import { FAKE } from './fixtures.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'hushout-prompt-'));
const submit = (prompt: unknown, cwd = tmp()) => ({ hook_event_name: 'UserPromptSubmit', prompt, cwd });
const out = (r: { output?: object }) => r.output as Record<string, any> | undefined;

describe('prompt: @-attached secret files', () => {
  it('finds secret files attached with @', () => {
    assert.deepEqual(secretFileMentions('what is in @.env ?'), ['.env']);
    assert.deepEqual(secretFileMentions('compare @config/.env.local and @"my dir/.env.production"'), ['config/.env.local', 'my dir/.env.production']);
    assert.deepEqual(secretFileMentions('see @.env.'), ['.env']);
    assert.deepEqual(secretFileMentions('(@~/.npmrc)'), ['~/.npmrc']);
    assert.deepEqual(secretFileMentions('@~/.ssh/id_ed25519 and @certs/server.key'), ['~/.ssh/id_ed25519', 'certs/server.key']);
    assert.deepEqual(secretFileMentions('@~/.aws/credentials @.env#L2-3'), ['~/.aws/credentials', '.env']);
  });

  it('ignores templates, public keys, ordinary files and e-mail addresses', () => {
    for (const p of ['@.env.example', '@.env.sample', '@~/.ssh/id_ed25519.pub', '@src/env.ts', '@README.md', 'mail me@example.com',
      'user@.env', '@credentials', '@team please check .env', '@.environment']) {
      assert.deepEqual(secretFileMentions(p), [], p);
    }
  });
});

describe('prompt: UserPromptSubmit hook', () => {
  it('blocks a prompt that attaches .env, without echoing the prompt', () => {
    const o = out(runHook(submit('what is in @.env ?'), {}))!;
    assert.equal(o['decision'], 'block');
    assert.equal(o['hookSpecificOutput'].suppressOriginalPrompt, true);
    assert.match(o['reason'], /NOT sent/);
    assert.match(o['reason'], /@\.env/);
  });

  it('blocks a prompt containing a known-format secret, naming the rule but never the value', () => {
    const o = out(runHook(submit(`my token is ${FAKE.github}, why does push fail?`), {}))!;
    assert.equal(o['decision'], 'block');
    assert.match(o['reason'], /github/);
    assert.ok(!JSON.stringify(o).includes(FAKE.github));
  });

  it("blocks a prompt containing an exact value from the project's .env", () => {
    const cwd = tmp();
    const value = 'zq' + 'Custom7Value9Secret4Xy';
    writeFileSync(join(cwd, '.env'), `MY_SERVICE_SECRET=${value}\n`);
    const o = out(runHook(submit(`the secret is ${value}`, cwd), {}))!;
    assert.equal(o['decision'], 'block');
    assert.match(o['reason'], /MY_SERVICE_SECRET/);
    assert.ok(!JSON.stringify(o).includes(value));
  });

  it('lets ordinary prompts through untouched', () => {
    for (const p of ['fix the failing test in src/app.ts', 'read .env and tell me which port we use', 'set API_KEY=your-key-here in the docs',
      'look at @src/config.ts']) {
      assert.equal(runHook(submit(p), {}).output, undefined, p);
    }
  });

  it('warn mode sends the prompt and tells the model instead', () => {
    const o = out(runHook(submit('what is in @.env ?'), { HUSHOUT_PROMPT_SCAN: 'warn' }))!;
    assert.equal(o['decision'], undefined);
    assert.equal(o['hookSpecificOutput'].hookEventName, 'UserPromptSubmit');
    assert.match(o['hookSpecificOutput'].additionalContext, /hushout WARNING/);
  });

  it('off mode does nothing; unknown values fall back to block', () => {
    assert.equal(runHook(submit('@.env'), { HUSHOUT_PROMPT_SCAN: 'off' }).output, undefined);
    assert.equal(promptScanMode({ HUSHOUT_PROMPT_SCAN: 'OFF ' }), 'off');
    assert.equal(promptScanMode({ HUSHOUT_PROMPT_SCAN: 'nonsense' }), 'block');
    assert.equal(promptScanMode({}), 'block');
  });

  it('handles a missing or non-string prompt', () => {
    assert.equal(runHook({ hook_event_name: 'UserPromptSubmit' }, {}).output, undefined);
    assert.equal(runHook(submit(42), {}).output, undefined);
  });
});
