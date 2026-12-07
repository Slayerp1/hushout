# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.3]: 2026-12-07

### Added
- Known secrets are also redacted in their URL-encoded and base64/base64url forms (#11).
- `basic-auth` rule: HTTP Basic credentials (`curl -v`, logs) and Docker `config.json` `auth` values, only when they decode to
  `user:password`. No matches across 5,097 dependency and source files.

## [0.1.2]: 2026-12-07

### Fixed
- `.env` values in quotes that span several lines (e.g. PEM private keys) were read as just their first line, with the opening
  quote, so the exact-value match missed them. Each long line of such a value is now also matched on its own.

### Added
- GitLab personal access tokens (`glpat-`).
- Live canary scenarios for MCP tool output and WebFetch (both redacted; see the WebFetch note in the README).
- Contributor docs: expanded CONTRIBUTING, `docs/adding-a-rule.md`, issue and PR templates, Code of Conduct.
- CI: CodeQL, dependency review on pull requests, a gitleaks history scan, and Dependabot for Actions and npm.

## [0.1.1]: 2026-12-07

### Added
- Claude Code plugin packaging: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `hooks/hooks.json`. Install with
  `claude plugin install hushout --marketplace Nivethan1/hushout`. The plugin declares no network hosts.
- Compiled `dist/src` is committed for the plugin; CI fails if it drifts from `src/`.

### Changed
- Requires Node.js 22+ (Node 20 is end-of-life). CI covers Node 22, 24 and 26 on Linux, Windows and macOS.
- README lists Prismor under related projects.

## [0.1.0]: 2026-12-07

### Added
- `hushout hook`: Claude Code PostToolUse hook that redacts secrets in tool output via `updatedToolOutput`, preserving the output shape.
- Exact-value matching from `.env*` files (cwd and parents), `~/.npmrc`, `~/.pypirc` and secret-named environment variables.
- 15 credential-format rules, with a placeholder filter and a false-positive test suite.
- `hushout install` / `uninstall`: idempotent settings.json management with backup.
- `hushout scan`: read-only transcript audit (counts only).
- `hushout redact`: stdin filter.
- `PostToolUseFailure` hook: warns the model (and asks it to tell the user to rotate) when a failed tool call exposed a secret. Claude Code
  does not allow replacing failed-call output.
- `scripts/live-canary.mjs`: live end-to-end verification against headless Claude Code (dev only, not published).

### Security
- Fails closed on internal errors. ReDoS-resistance tests (adversarial inputs up to 1 MB). Install refuses shell metacharacters in paths.
