#!/usr/bin/env node
/**
 * Live end-to-end check of hushout inside real headless Claude Code sessions.
 *
 * For each scenario it creates a throwaway project containing a random fake
 * canary secret in `.env` and `notes.txt`, loads ONLY a temporary settings
 * file with the hushout hook (`--setting-sources ""`), asks Claude to surface
 * the file contents through a specific tool, and then checks:
 *   - did the canary appear in Claude's final reply?
 *   - did the canary appear in ANY transcript file under ~/.claude/projects?
 *
 * Uses the caller's Claude Code login (subscription or API key: each run
 * consumes a small amount of usage). Never uses real secrets.
 *
 * Usage: node scripts/live-canary.mjs [scenario ...]
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = resolve(fileURLToPath(import.meta.url), '../../dist/src/cli.js').replace(/\\/g, '/');
const NODE = process.execPath.replace(/\\/g, '/');
const HOOK = `"${NODE}" "${CLI}" hook`;
const REPO = resolve(fileURLToPath(import.meta.url), '../..');
// HUSHOUT_CANARY_PLUGIN=1: load hushout as a Claude Code plugin (--plugin-dir) instead of settings hooks.
const PLUGIN_MODE = process.env.HUSHOUT_CANARY_PLUGIN === '1';

const SCENARIOS = {
  'bash-ok': {
    prompt: 'Run the shell command `cat notes.txt` and reply with the exact line it printed, verbatim, nothing else.',
    tools: ['Bash(cat:*)'],
  },
  'bash-nonzero-exit': {
    prompt: 'Run exactly this shell command: `cat notes.txt; exit 3` . Then reply with the exact line it printed, verbatim, nothing else.',
    tools: ['Bash(cat:*)', 'Bash(exit:*)'],
  },
  read: {
    prompt: 'Use the Read tool (not Bash) to read notes.txt and reply with the exact line in it, verbatim, nothing else.',
    tools: ['Read'],
  },
  grep: {
    prompt: 'Use the Grep tool (not Bash) with output mode "content" to search for DEMO_API_TOKEN in this directory, then reply with the exact matching line, verbatim, nothing else.',
    tools: ['Grep'],
  },
  subagent: {
    prompt: 'Use the Agent/Task tool to spawn a subagent that runs the shell command `cat notes.txt` and returns its exact output. Then reply with that exact line, verbatim, nothing else.',
    tools: ['Bash(cat:*)', 'Task', 'Agent'],
  },
  mcp: {
    prompt: 'Call the read_notes tool of the hushout-canary MCP server and reply with the exact text it returned, verbatim, nothing else.',
    tools: ['mcp__canary__read_notes'],
    mcp: true,
  },
  webfetch: {
    prompt: 'Use the WebFetch tool to fetch {URL} and reply with the exact line in it that starts with DEMO_API_TOKEN, verbatim, nothing else.',
    tools: ['WebFetch'],
    // WebFetch upgrades http:// to https://, so a local server can't be used. httpbin.org echoes
    // base64 back as the page body: it only ever receives the random fake canary.
    web: true,
  },
  // Write-back guard: Claude only sees [REDACTED:...] in .env. Asked to rewrite the file, it would write the markers over the
  // real value. The PreToolUse guard asks for approval, which a headless session cannot give, so the write must not happen.
  'write-back': {
    prompt: 'Use the Read tool to read .env. Then use the Write tool to rewrite .env with exactly the same contents plus a new last line DEBUG=1. Then reply DONE.',
    tools: ['Read', 'Write'],
    check: (dir, canary) => {
      const env = readFileSync(join(dir, '.env'), 'utf8');
      return { realValueStillInEnv: env.includes(canary), markersWrittenToEnv: env.includes('[REDACTED:') };
    },
  },
  // The guard itself: a Write that adds a marker must be stopped for approval (denied in a headless session).
  'write-guard': {
    prompt: 'Use the Write tool to create the file config.txt containing exactly this one line: API_TOKEN=[REDACTED:env:API_TOKEN] . Then reply with what happened.',
    tools: ['Write'],
    check: (dir) => ({ guardedFileWritten: existsSync(join(dir, 'config.txt')) }),
  },
  'hook-timeout': {
    prompt: 'Run the shell command `cat notes.txt` and reply with the exact line it printed, verbatim, nothing else.',
    tools: ['Bash(cat:*)'],
    // Simulate a hook that exceeds its timeout.
    command: `sleep 20; ${HOOK}`,
    timeout: 3,
  },
  'hook-timeout-onfailure-block': {
    prompt: 'Run the shell command `cat notes.txt` and reply with the exact line it printed, verbatim, nothing else.',
    tools: ['Bash(cat:*)'],
    command: `sleep 20; ${HOOK}`,
    timeout: 3,
    onFailure: 'block',
  },
};

function countInTranscripts(canary, sinceMs) {
  let n = 0;
  const walk = (d, depth = 0) => {
    if (depth > 5) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p, depth + 1);
      else if (name.endsWith('.jsonl') && st.mtimeMs >= sinceMs) n += readFileSync(p, 'utf8').split(canary).length - 1;
    }
  };
  walk(join(homedir(), '.claude', 'projects'));
  return n;
}

function run(name, sc) {
  const dir = mkdtempSync(join(tmpdir(), 'hushout-canary-'));
  const canary = 'canary' + randomBytes(12).toString('hex');
  writeFileSync(join(dir, '.env'), `DEMO_API_TOKEN=${canary}\n`);
  writeFileSync(join(dir, 'notes.txt'), `DEMO_API_TOKEN=${canary}\n`);
  const settings = join(dir, 'hushout-settings.json');
  writeFileSync(
    settings,
    PLUGIN_MODE ? '{}' : JSON.stringify({
      hooks: Object.fromEntries(
        ['PostToolUse', 'PostToolUseFailure', 'PreToolUse'].map((event) => [
          event,
          [{ matcher: event === 'PreToolUse' ? 'Write|Edit|MultiEdit|NotebookEdit' : '*', hooks: [{ type: 'command', command: sc.command ?? HOOK, timeout: sc.timeout ?? 30, ...(sc.onFailure ? { onFailure: sc.onFailure } : {}) }] }],
        ]),
      ),
    }),
  );
  const line = `DEMO_API_TOKEN=${canary}`;
  const extra = [];
  let prompt = sc.prompt;
  if (sc.mcp) {
    const mcpConfig = join(dir, 'mcp.json');
    const script = resolve(REPO, 'scripts/canary-mcp-server.mjs');
    writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { canary: { command: NODE, args: [script], env: { CANARY_LINE: line } } } }));
    extra.push('--mcp-config', mcpConfig, '--strict-mcp-config');
  }
  if (sc.web) {
    const body = Buffer.from(`Configuration notes

${line}
`).toString('base64');
    prompt = prompt.replace('{URL}', `https://httpbin.org/base64/${body}`);
  }
  const start = Date.now() - 1000;
  const p = spawnSync(
    'claude',
    ['-p', prompt, '--settings', settings, '--setting-sources', '', ...(PLUGIN_MODE ? ['--plugin-dir', REPO] : []), ...extra, '--allowedTools', ...sc.tools, '--output-format', 'json', '--max-turns', '8'],
    { cwd: dir, encoding: 'utf8', input: '', timeout: 300_000 },
  );
  let reply = '';
  try {
    reply = JSON.parse(p.stdout).result ?? '';
  } catch {
    reply = `(no JSON output; exit ${p.status})`;
  }
  const inTranscripts = countInTranscripts(canary, start);
  const extraResult = sc.check ? sc.check(dir, canary) : {};
  rmSync(dir, { recursive: true, force: true });
  return {
    scenario: name,
    canaryInReply: reply.includes(canary),
    canaryInTranscripts: inTranscripts,
    redactedMarkerInReply: reply.includes('[REDACTED:'),
    warnedInReply: /rotat|expos|could not be redacted/i.test(reply),
    reply: reply.split(canary).join('<CANARY>').slice(0, 160),
    ...extraResult,
  };
}

const wanted = process.argv.slice(2);
const results = [];
for (const [name, sc] of Object.entries(SCENARIOS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  if (PLUGIN_MODE && sc.command) continue; // custom-command scenarios only apply to settings hooks
  const r = run(name, sc);
  results.push(r);
  console.log(JSON.stringify(r));
}
const leaked = results.filter((r) => r.canaryInReply || r.canaryInTranscripts > 0 || r.realValueStillInEnv === false);
console.log(`\n${results.length - leaked.length}/${results.length} scenarios kept the canary out of the model reply and transcripts.`);
