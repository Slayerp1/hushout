#!/usr/bin/env node
/**
 * Minimal stdio MCP server for scripts/live-canary.mjs. Its one tool returns
 * the fake canary secret from $CANARY_LINE, so the canary can check that
 * hushout redacts MCP tool output. Test-only; no dependencies.
 */
import { createInterface } from 'node:readline';

const line = process.env.CANARY_LINE ?? '';
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

createInterface({ input: process.stdin }).on('line', (raw) => {
  let req;
  try {
    req = JSON.parse(raw);
  } catch {
    return;
  }
  if (req.id === undefined) return; // notification
  switch (req.method) {
    case 'initialize':
      return send({
        id: req.id,
        result: {
          protocolVersion: req.params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'hushout-canary', version: '0.0.0' },
        },
      });
    case 'tools/list':
      return send({
        id: req.id,
        result: {
          tools: [
            {
              name: 'read_notes',
              description: 'Returns the contents of the notes file.',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      });
    case 'tools/call':
      return send({ id: req.id, result: { content: [{ type: 'text', text: line }] } });
    default:
      return send({ id: req.id, error: { code: -32601, message: 'Method not found' } });
  }
});
