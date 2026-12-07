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

## Verifying a release

From 0.2.0, npm releases are published by GitHub Actions ([`publish.yml`](.github/workflows/publish.yml)) with npm trusted publishing
(no npm token exists) and a signed [SLSA provenance](https://slsa.dev) statement. A release is only published after every CI job (3 OS ×
3 Node versions), CodeQL and the full-history secret scan have passed on the tagged commit, and the job that holds the publishing
credential publishes the exact tarball the tests ran against.

```sh
npm install hushout && npm audit signatures   # verifies the registry signature and the provenance attestation
```

The provenance names the repository, workflow and commit that built the package; the npm page links to it. Note for 0.2.0 only: it was
published by a manual run from `main`, so its provenance names commit `110f988` (main at that time) rather than the release commit
`79d1302`. The package contents were built from the `v0.2.0` tag and are byte-identical to a local build of that tag
(`sha512-W9XxpP4X…`). Later releases are published only from the release itself, so their provenance names the tagged commit.
