import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRedactor, redactDeep, type Hits } from '../src/redact.js';
import { FAKE } from './fixtures.js';

const r = createRedactor([]);
const red = (s: string) => {
  const hits: Hits = new Map();
  return { out: r.string(s, hits), hits };
};

describe('pattern rules', () => {
  const cases: [string, string, string][] = [
    ['github-token', `token: ${FAKE.github}`, FAKE.github],
    ['github-pat', FAKE.githubPat, FAKE.githubPat],
    ['anthropic-key', `ANTHROPIC_API_KEY=${FAKE.anthropic}`, FAKE.anthropic],
    ['openai-key', `key ${FAKE.openai} end`, FAKE.openai],
    ['aws-access-key-id', `id=${FAKE.awsId}`, FAKE.awsId],
    ['aws-secret-access-key', `aws_secret_access_key = ${FAKE.awsSecret}`, FAKE.awsSecret],
    ['stripe-key', FAKE.stripe, FAKE.stripe],
    ['slack-token', FAKE.slack, FAKE.slack],
    ['google-api-key', FAKE.google, FAKE.google],
    ['gitlab-pat', `token: ${FAKE.gitlab}`, FAKE.gitlab],
    ['npm-token', `//registry.npmjs.org/:_authToken=${FAKE.npm}`, FAKE.npm],
    ['supabase-secret-key', FAKE.supabaseSecret, FAKE.supabaseSecret],
    ['jwt', `Authorization: Bearer ${FAKE.jwt}`, FAKE.jwt],
    ['private-key', `key:\n${FAKE.pem}\nafter`, FAKE.pem],
  ];
  for (const [id, input, secret] of cases) {
    it(`redacts ${id}`, () => {
      const { out, hits } = red(input);
      assert.ok(!out.includes(secret), out);
      assert.ok(hits.size > 0);
    });
  }

  it('redacts only the password in a connection URL', () => {
    const { out } = red(`DATABASE_URL=postgres://app_user:${FAKE.dbPassword}@db.example.com:5432/app`);
    assert.equal(out, 'DATABASE_URL=postgres://app_user:[REDACTED:url-password]@db.example.com:5432/app');
  });

  it('redacts secret-named assignments with credential-like values', () => {
    const { out } = red('WEBHOOK_' + 'SECRET="' + 'a1b2c3d4' + 'e5f6g7h8"');
    assert.ok(out.includes('[REDACTED:secret-assignment]'), out);
  });

  it('keeps surrounding text intact', () => {
    const { out } = red(`before ${FAKE.github} after`);
    assert.equal(out, 'before [REDACTED:github-token] after');
  });
});

describe('false positives', () => {
  const benign = [
    'NODE_ENV=production',
    'glpat-short',
    'PORT=3000',
    'const password: string = getPassword()',
    'function getToken(): Promise<string> {',
    'postgres://localhost:5432/app',
    'https://example.com/path?x=1',
    `VITE_SUPABASE_PUBLISHABLE_KEY=${FAKE.supabasePublishable}`,
    'git commit 3f2a9c1d8e7b6a5f4e3d2c1b0a9f8e7d6c5b4a39',
    'AUTHOR_EMAIL=dev1234567890@example.com',
    'sha256-Ab3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z',
    // placeholders and code found while dogfooding on real transcripts
    '// scheme://user:PASSWORD@host',
    'DATABASE_URL=postgres://app_user:${FAKE.dbPassword}@db.example.com/app',
    'redis://default:$REDIS_PASSWORD@cache:6379',
    'postgres://user:<password>@localhost/db',
    'already redacted: postgres://u:[REDACTED:url-password]@h/db',
  ];
  for (const s of benign) {
    it(`leaves alone: ${s.slice(0, 50)}`, () => assert.equal(red(s).out, s));
  }
});

describe('exact known values', () => {
  it('redacts values with no recognisable pattern', () => {
    const rk = createRedactor([{ name: 'STRIPE_WEBHOOK_SECRET', value: FAKE.custom }]);
    const hits: Hits = new Map();
    const out = rk.string(`echo ${FAKE.custom} | base64; again ${FAKE.custom}`, hits);
    assert.ok(!out.includes(FAKE.custom));
    assert.equal(hits.get('env:STRIPE_WEBHOOK_SECRET'), 2);
  });

  it('replaces the longest value first when one contains another', () => {
    const rk = createRedactor([
      { name: 'LONG_TOKEN', value: 'abcd1234efgh5678ijkl' },
      { name: 'SHORT_TOKEN', value: 'abcd1234' },
    ]);
    const out = rk.string('x abcd1234efgh5678ijkl y abcd1234 z', new Map());
    assert.equal(out, 'x [REDACTED:env:LONG_TOKEN] y [REDACTED:env:SHORT_TOKEN] z');
  });
});

describe('redactDeep', () => {
  it('preserves the Bash output shape and non-string fields', () => {
    const resp = { stdout: `GITHUB_TOKEN=${FAKE.github}\n`, stderr: '', interrupted: false, isImage: false };
    const hits: Hits = new Map();
    const out = redactDeep(resp, r, hits) as typeof resp;
    assert.deepEqual(Object.keys(out), Object.keys(resp));
    assert.equal(out.interrupted, false);
    assert.equal(out.isImage, false);
    assert.ok(!out.stdout.includes(FAKE.github));
  });

  it('handles MCP content blocks and leaves image data alone', () => {
    const img = { type: 'image', data: 'iVBORw0KGgo' + 'A'.repeat(50), mimeType: 'image/png' };
    const resp = [{ type: 'text', text: FAKE.stripe }, img];
    const out = redactDeep(resp, r, new Map()) as [{ text: string }, typeof img];
    assert.equal(out[0].text, '[REDACTED:stripe-key]');
    assert.deepEqual(out[1], img);
  });
});
