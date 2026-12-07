# Adding a credential format

A rule is one regex in `src/rules.ts`. Typical PR: ~5 lines of source, ~15 lines of tests.

## 1. Find the official format

Link the provider's documentation (or a well-known scanner rule such as gitleaks' `config/gitleaks.toml`) in your PR.
Prefer prefixes the provider guarantees (`glpat-`, `hf_`, `dop_v1_`…) over "looks random": prefix rules have almost no false positives.

## 2. Add the rule

```ts
// src/rules.ts
{ id: 'gitlab-pat', re: /(?<s>\bglpat-[A-Za-z0-9_-]{20,})/dg },
```

- The `d` (indices) and `g` flags are required.
- Capture only the secret in the named group `s`; anything outside `s` stays visible to the model.
- `id` is kebab-case and appears in the marker: `[REDACTED:gitlab-pat]`.
- If a regex alone would match too much, add `accept: (secret) => boolean` to check the captured value (see `basic-auth`,
  which only redacts base64 that decodes to `user:password`).
- Avoid nested quantifiers like `(a+)+`: the ReDoS test feeds 1 MB of adversarial input to every rule and must stay fast.

## 3. Add a fake value and tests

```ts
// test/fixtures.ts: build it at runtime so no literal token is ever committed
gitlab: 'gl' + 'pat-' + mix(20),
```

```ts
// test/redact.test.ts: add a row to the `cases` table in describe('pattern rules')
['gitlab-pat', `token: ${FAKE.gitlab}`, FAKE.gitlab],
```

and add a near-miss to the `benign` list in describe('false positives'), e.g. `'glpat-short'` (too short to be a token).

## 4. Check and submit

```sh
npm test && npm run typecheck   # also rebuilds dist/src: commit it
```

Add a line under `## [Unreleased]` in `CHANGELOG.md` and list the provider in the README's "Known credential formats".
