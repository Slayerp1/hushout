/**
 * Pattern rules for well-known credential formats.
 *
 * Each regex must use the `d` flag and capture the secret in a named group `s`.
 * Only the `s` group is replaced, so surrounding context (e.g. `user:` in a URL)
 * stays readable for the model.
 */
export interface Rule {
  id: string;
  re: RegExp;
}

export const RULES: readonly Rule[] = [
  {
    id: 'private-key',
    re: /(?<s>-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----)/dg,
  },
  { id: 'anthropic-key', re: /(?<s>\bsk-ant-[A-Za-z0-9_-]{20,})/dg },
  { id: 'openai-key', re: /(?<s>\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,})/dg },
  { id: 'github-token', re: /(?<s>\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,})/dg },
  { id: 'github-pat', re: /(?<s>\bgithub_pat_[A-Za-z0-9_]{40,})/dg },
  { id: 'aws-access-key-id', re: /(?<s>\b(?:AKIA|ASIA)[0-9A-Z]{16})\b/dg },
  {
    id: 'aws-secret-access-key',
    re: /aws_secret_access_key["']?\s*[:=]\s*["']?(?<s>[A-Za-z0-9/+]{40})/dgi,
  },
  { id: 'stripe-key', re: /(?<s>\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,})/dg },
  { id: 'slack-token', re: /(?<s>\bxox[abprs]-[A-Za-z0-9-]{10,})/dg },
  { id: 'google-api-key', re: /(?<s>\bAIza[0-9A-Za-z_-]{35})/dg },
  { id: 'gitlab-pat', re: /(?<s>\bglpat-[A-Za-z0-9_-]{20,})/dg },
  { id: 'npm-token', re: /(?<s>\bnpm_[A-Za-z0-9]{36})/dg },
  { id: 'supabase-secret-key', re: /(?<s>\bsb_secret_[A-Za-z0-9_-]{20,})/dg },
  // JWTs: Supabase service_role keys are JWTs. Anon JWTs are public, but redacting them is harmless.
  { id: 'jwt', re: /(?<s>\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,})/dg },
  {
    // scheme://user:PASSWORD@host: redact only the password
    id: 'url-password',
    re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:(?<s>[^\s@'"/]{3,})@[^\s'"]+/dgi,
  },
  {
    // KEY=VALUE / key: "value" where the key name says it is secret and the value looks like a credential
    id: 'secret-assignment',
    re: /\b[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?(?<s>(?=[A-Za-z0-9_\-+/=.]*\d)[A-Za-z0-9_\-+/=.]{12,})(?![A-Za-z0-9_\-+/=.@:(])/dgi,
  },
];
