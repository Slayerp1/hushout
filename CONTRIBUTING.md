# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Ground rules

- **Never commit a real credential**, even an expired one. Build fake values at runtime the way `test/fixtures.ts` does
  (e.g. `'gh' + 'p_' + ...`), so the repo never contains literal token strings that scanners or GitHub push protection flag.
- Every new rule needs a positive test **and** at least one false-positive test (`test/redact.test.ts`).
- Keep runtime dependencies at zero.
- Bypasses are security issues: see [SECURITY.md](SECURITY.md).

## Setup

```sh
npm install
npm test          # build + node:test
npm run typecheck
```

## Good first contributions

- A credential format that isn't covered yet (one regex in `src/rules.ts` plus tests).
- A false positive you hit in real use (add it to the `false positives` suite, then fix).
- Tool output shapes for agents other than Claude Code.

## Pull requests

Keep them focused, describe the problem first, and note anything you couldn't test. AI-assisted contributions are fine if you have
reviewed and understood the change and say so in the PR.
