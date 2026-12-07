# Security Policy

## Reporting a vulnerability

A bypass (a credential format or code path that leaks a secret through hushout) is a security issue. Please report it privately via
GitHub's **Report a vulnerability** button (Security → Advisories) rather than a public issue, and **never include a real credential**
in any report. Describe the format, or use a fake value.

Expect an acknowledgement within 7 days. This is a volunteer-maintained project with no SLA.

## Scope and threat model

hushout reduces accidental exposure of secrets to an AI model through tool output. It is not a sandbox and does not protect against a
malicious agent or prompt injection that deliberately exfiltrates data (e.g. by encoding it or sending it over the network before
output is produced). The full threat model, including what Claude Code itself prevents hushout from covering, is in
[docs/threat-model.md](docs/threat-model.md).

## Design commitments

- No network access, no telemetry, no runtime dependencies.
- Secret values are never logged or printed by hushout itself; reports contain rule names and counts only.
- Fails closed by default.
