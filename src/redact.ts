import { RULES, type Rule } from './rules.js';
import type { KnownSecret } from './secrets.js';

export type Hits = Map<string, number>;

export interface Redactor {
  /** Redact one string. Adds rule/variable ids to `hits`. */
  string(text: string, hits: Hits): string;
}

const marker = (id: string) => `[REDACTED:${id}]`;

/** Values that are placeholders or code, not credentials: `${VAR}`, `$VAR`, `<token>`, `PASSWORD`, `xxxx`, `****`. */
const PLACEHOLDER =
  /^(\$\{[^}]*\}|\$\(?[A-Za-z_][A-Za-z0-9_]*\)?|%[A-Za-z_]+%|<[^>]*>|\{\{[^}]*\}\}|\[REDACTED:.*|(?:your[_-]?)?(?:password|passwd|pass|secret|token|api[_-]?key|changeme|example)s?|x{4,}|\*{3,}|\.{3,})$/i;

function bump(hits: Hits, id: string, n = 1) {
  hits.set(id, (hits.get(id) ?? 0) + n);
}

function applyRule(text: string, rule: Rule, hits: Hits): string {
  rule.re.lastIndex = 0;
  let out = '';
  let last = 0;
  for (const m of text.matchAll(rule.re)) {
    const span = m.indices?.groups?.['s'];
    if (!span) continue;
    const [start, end] = span;
    if (PLACEHOLDER.test(text.slice(start, end))) continue;
    out += text.slice(last, start) + marker(rule.id);
    last = end;
    bump(hits, rule.id);
  }
  return last === 0 ? text : out + text.slice(last);
}

export function createRedactor(known: readonly KnownSecret[], rules: readonly Rule[] = RULES): Redactor {
  return {
    string(text, hits) {
      let out = text;
      // Exact known values first (longest first; collectKnownSecrets sorts them).
      for (const k of known) {
        if (!out.includes(k.value)) continue;
        const parts = out.split(k.value);
        bump(hits, `env:${k.name}`, parts.length - 1);
        out = parts.join(marker(`env:${k.name}`));
      }
      for (const rule of rules) out = applyRule(out, rule, hits);
      return out;
    },
  };
}

/**
 * Redact every string leaf of an arbitrary JSON value, preserving its shape.
 * Tool outputs are structured (Bash: {stdout, stderr, interrupted, isImage}; MCP: content blocks),
 * and Claude Code requires a replacement to match the original shape.
 */
export function redactDeep(value: unknown, r: Redactor, hits: Hits): unknown {
  if (typeof value === 'string') return r.string(value, hits);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, r, hits));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      // Never touch binary payloads (images are base64 and can't contain readable secrets we'd want to keep).
      out[k] = k === 'data' && (value as Record<string, unknown>)['type'] === 'image' ? v : redactDeep(v, r, hits);
    }
    return out;
  }
  return value;
}

/** Replace every string leaf with `message`, preserving shape. Used when failing closed. */
export function withholdDeep(value: unknown, message: string): unknown {
  if (typeof value === 'string') return message;
  if (Array.isArray(value)) return value.map((v) => withholdDeep(v, message));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withholdDeep(v, message)]));
  }
  return value;
}

export function summarize(hits: Hits): string {
  return [...hits.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => (n > 1 ? `${id} ×${n}` : id))
    .join(', ');
}
