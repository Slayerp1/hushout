#!/usr/bin/env node
// Reproducible benchmarks: `npm run build && node scripts/bench.mjs`.
// Prints median timings; uses only synthetic data. Numbers depend on the machine, so compare runs on one machine.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRedactor } from '../dist/src/redact.js';
import { scanTranscripts } from '../dist/src/scan.js';

const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const time = (fn, runs = 5) => median(Array.from({ length: runs }, () => { const t = performance.now(); fn(); return performance.now() - t; }));
const mix = (n, seed = 1) => { let s = seed, o = ''; while (o.length < n) { s = (s * 1664525 + 1013904223) >>> 0; o += 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[s % 56]; } return o; };
const fakeToken = 'gh' + 'p_' + mix(36);
const logText = (kb) => { const line = `2026-12-07T10:00:00Z INFO request id=${mix(12)} path=/api/v1/items status=200 ms=12\n`; return line.repeat(Math.ceil((kb * 1024) / line.length)); };
const rows = [];
const row = (name, ms) => rows.push([name, ms < 10 ? ms.toFixed(2) : ms.toFixed(0)]);

const known = (n) => Array.from({ length: n }, (_, i) => ({ name: `SECRET_${i}`, value: mix(32, i + 7) }));
for (const n of [0, 20, 200]) {
  const r = createRedactor(known(n));
  for (const kb of [10, 100, 1024]) {
    const text = logText(kb) + `token ${fakeToken}\n`;
    row(`redact ${kb} KB log, ${n} known secrets`, time(() => r.string(text, new Map())));
  }
}

const big = 'eyJ-'.repeat(256 * 1024);
row('redact 1 MB crafted worst case (jwt-like run)', time(() => createRedactor([]).string(big, new Map()), 3));

// End to end: Node startup + reading .env files + redaction, as Claude Code runs it.
const dir = mkdtempSync(join(tmpdir(), 'hushout-bench-'));
writeFileSync(join(dir, '.env'), known(20).map((k) => `${k.name}=${k.value}`).join('\n'));
const event = (kb) => JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: dir, tool_response: { stdout: logText(kb) + fakeToken, stderr: '', interrupted: false, isImage: false } });
for (const kb of [1, 100, 1024]) {
  const input = event(kb);
  row(`hook process end to end, ${kb} KB output`, time(() => spawnSync(process.execPath, ['dist/src/cli.js', 'hook'], { input }), 7));
}

const tdir = join(dir, 'transcripts');
mkdirSync(tdir);
for (let i = 0; i < 20; i++) writeFileSync(join(tdir, `s${i}.jsonl`), logText(512));
row('scan 20 transcripts (10 MB total)', time(() => scanTranscripts(tdir, known(20)), 3));

console.log(`Node ${process.versions.node}, ${process.platform}/${process.arch}\n`);
console.log('| Benchmark | median ms |\n|---|---:|');
for (const [n, ms] of rows) console.log(`| ${n} | ${ms} |`);
