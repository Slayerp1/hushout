/**
 * Claude Code PostToolUse hook.
 *
 * Reads the hook event JSON from stdin. If the tool output contains secrets,
 * prints a `hookSpecificOutput.updatedToolOutput` with the same shape but the
 * secrets replaced, so the model never sees them.
 *
 * Docs: https://code.claude.com/docs/en/hooks (PostToolUse → updatedToolOutput)
 *
 * Failure policy: fail CLOSED. If redaction throws, the output is withheld
 * (every string replaced with a notice) unless HUSHOUT_FAIL_OPEN=1.
 */
import { createRedactor, redactDeep, summarize, withholdDeep, type Hits } from './redact.js';
import { collectKnownSecrets } from './secrets.js';

export interface HookInput {
  hook_event_name?: string;
  tool_name?: string;
  tool_response?: unknown;
  /** PostToolUseFailure: description of what went wrong (may include the command's output). */
  error?: unknown;
  cwd?: string;
}

/**
 * PostToolUseFailure (e.g. a Bash command that exits non-zero) CANNOT replace what Claude sees.
 * Claude Code only honours output replacement on PostToolUse. The best we can do is detect the
 * exposure and tell the model (and, through it, the user) so the credential can be rotated.
 */
function runFailureHook(input: HookInput, env: NodeJS.ProcessEnv, home?: string): HookResult {
  const hits: Hits = new Map();
  try {
    const known = collectKnownSecrets({ cwd: input.cwd ?? process.cwd(), env, home });
    redactDeep([input.error, input.tool_response], createRedactor(known), hits);
  } catch {
    return { hits };
  }
  if (hits.size === 0) return { hits };
  return {
    hits,
    output: {
      hookSpecificOutput: {
        hookEventName: 'PostToolUseFailure',
        additionalContext:
          `hushout WARNING: this failed ${input.tool_name ?? 'tool'} call's output contained secret values (${summarize(hits)}) ` +
          'that could NOT be redacted, because Claude Code does not allow hooks to replace the output of failed tool calls. ' +
          'Do not repeat, quote, store, transmit or use these values; refer to them only by variable name. ' +
          'Tell the user that these credentials were exposed to the model in this session so they can rotate them.',
      },
    },
  };
}

export interface HookResult {
  /** JSON to print on stdout, or undefined to print nothing (no change). */
  output?: object;
  hits: Hits;
}

export function runHook(input: HookInput, env: NodeJS.ProcessEnv = process.env, home?: string): HookResult {
  const hits: Hits = new Map();
  if (input.hook_event_name === 'PostToolUseFailure') return runFailureHook(input, env, home);
  if (input.hook_event_name !== 'PostToolUse' || input.tool_response === undefined) return { hits };

  try {
    const known = collectKnownSecrets({ cwd: input.cwd ?? process.cwd(), env, home });
    const redacted = redactDeep(input.tool_response, createRedactor(known), hits);
    if (hits.size === 0) return { hits };
    return {
      hits,
      output: {
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          updatedToolOutput: redacted,
          additionalContext:
            `hushout redacted secret values from this ${input.tool_name ?? 'tool'} output (${summarize(hits)}). ` +
            'The [REDACTED:...] markers are intentional. Refer to these values by variable name; do not try to print, ' +
            'decode or reconstruct them.',
        },
      },
    };
  } catch (err) {
    if (env['HUSHOUT_FAIL_OPEN'] === '1') return { hits };
    const msg = `[hushout: output withheld because redaction failed: ${(err as Error).message}]`;
    return {
      hits,
      output: {
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          updatedToolOutput: withholdDeep(input.tool_response, msg),
        },
      },
    };
  }
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
