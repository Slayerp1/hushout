/**
 * Read-only audit of agent transcripts (JSONL) for secrets that were already
 * stored before hushout was installed. Reports counts per rule and file;
 * never prints secret values.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRedactor, type Hits } from './redact.js';
import type { KnownSecret } from './secrets.js';

export interface FileReport {
  file: string;
  hits: Hits;
}

function* walk(dir: string, depth = 0): Generator<string> {
  if (depth > 6) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) yield* walk(p, depth + 1);
    else if (name.endsWith('.jsonl')) yield p;
  }
}

export function scanTranscripts(root: string, known: readonly KnownSecret[]): FileReport[] {
  const r = createRedactor(known);
  const reports: FileReport[] = [];
  for (const file of walk(root)) {
    const hits: Hits = new Map();
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    // JSON-escaped newlines inside strings don't affect single-line token patterns.
    for (const line of text.split('\n')) if (line) r.string(line, hits);
    if (hits.size) reports.push({ file, hits });
  }
  return reports;
}
