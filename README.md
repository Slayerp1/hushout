# hushout

**Redact secrets from AI coding-agent tool output before the model sees them.**

Coding agents run commands like `env`, `cat .env.local`, `npm config ls` or `docker inspect`, and the output (often containing live
API keys) goes straight into the model's context and the session transcript. Blocking risky commands up front can't cover every case:
secrets show up in stack traces, logs, test output and config dumps.

hushout is a [Claude Code](https://code.claude.com/docs/en/hooks) **PostToolUse hook** that rewrites tool output *after* the tool runs
and *before* the model reads it.

> **Important limitation:** Claude Code only lets hooks replace the output of tool calls that **succeed**. If a command fails (e.g. a
> Bash command exits non-zero), its output reaches the model unredacted, and by default hushout can only warn. An
> [experimental option](#failed-commands-experimental-option) closes this gap for commands that read `.env` files and other secret
> sources, at the cost of approval prompts. See [Verified behaviour](#verified-behaviour).

```
$ cat .env.local                      what the model sees
STRIPE_WEBHOOK_SECRET=whsec_9f…   →   STRIPE_WEBHOOK_SECRET=[REDACTED:env:STRIPE_WEBHOOK_SECRET]
DATABASE_URL=postgres://app:hunt…  →   DATABASE_URL=postgres://app:[REDACTED:url-password]@db.internal/app
GITHUB_TOKEN=ghp_…                 →   GITHUB_TOKEN=[REDACTED:github-token]
```

## How it finds secrets

1. **Exact values you actually have.** It reads the `.env*` files in the working directory and its parents (`.env.example` and other
   templates are skipped), `~/.npmrc` auth tokens, `~/.pypirc` passwords, and secret-named environment variables. Any of those values
   is redacted wherever it appears in successful tool output, even custom tokens with no recognisable format.
   Their **JSON-escaped**, **URL-encoded** and **base64/base64url** forms are redacted too (base64 only for values of 8+ characters, so
   short strings can't match by chance). Other encodings (hex, base64 of a value combined with other text) are not covered.
2. **Known credential formats:** PEM and PGP private keys (including a key cut off before its END line, e.g. `head -5 id_rsa`),
   Anthropic, OpenAI, GitHub, GitLab, AWS, Stripe, Slack, Google, npm, Hugging Face access tokens, Supabase secret keys, JWTs,
   passwords in connection URLs, HTTP Basic credentials (`Authorization: Basic …`) and Docker `config.json` `auth` values (only when
   they decode to `user:password`), and `*_SECRET=`/`*_TOKEN=`-style assignments.

Values that are public by name (`*_PUBLISHABLE_KEY`, `*_URL`, `*_HOST`, …) and ordinary config (`NODE_ENV=production`, ports, paths) are
left alone. The test suite includes false-positive cases found by running hushout on real transcripts.

The model is also told (via `additionalContext`) that the markers are intentional, that it should refer to the values by variable name,
and that it must not write the markers back into files.

**Write-back guard.** The model only ever sees `[REDACTED:…]`, so if it rewrote a `.env` file with the Write tool, the real secrets in that
file would be replaced by marker text. A `PreToolUse` hook on Write, Edit, MultiEdit and NotebookEdit checks whether a change would *add*
markers to a file; if so, Claude Code asks you before writing. Markers already in the file (docs, tests) don't trigger it.

**Prompts and `@`-attached files.** Tool hooks can't see what *you* send. A file attached with `@` (e.g. `@.env`) is added to the
conversation without any tool call, so before 0.4.0 its secrets reached the model unredacted. A `UserPromptSubmit` hook now
**blocks** a prompt that attaches a secret file (`.env*` except templates, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`,
`~/.aws/credentials`, `~/.docker/config.json`, SSH private keys, `*.pem`/`*.key`…) or that contains a known secret value or format.
The message tells you why and what to do instead (for a file: ask Claude to *read* it, so its output is redacted). Claude Code only
lets this hook block or add context, not edit your prompt. A blocked prompt is never sent to the model (verified: zero model turns),
but Claude Code may still keep it in local files such as the session transcript. Set `HUSHOUT_PROMPT_SCAN=warn` or `off` to change
this (see [Configuration](#configuration)).

## Install

Requires Node.js 22+ (on your `PATH`) and Claude Code.

**As a Claude Code plugin** (tested on Claude Code 2.1.339):

```sh
claude plugin marketplace add Nivethan1/hushout#stable
claude plugin install hushout@hushout             # add --scope local to try it in one project first
```

`#stable` follows released versions only: the `stable` branch moves to a release after its CI, security checks and npm publish
have passed. Without `#stable` you follow `main`, which can contain unreleased changes.

The plugin runs the compiled hook from this repository (`dist/src`, checked in CI against the source). It makes no network calls.

**Or from npm:**

```sh
npm install -g hushout
hushout install            # adds the hook to ~/.claude/settings.json (all projects)
# or: hushout install --project   (.claude/settings.json, shared with your team)
#     hushout install --local     (.claude/settings.local.json, just you, this project)
```

It registers four hooks: `PostToolUse` (redacts), `PostToolUseFailure` (warns, see below), `PreToolUse` on file-writing tools (the
write-back guard) and `UserPromptSubmit` (prompt and `@`-file check). `install` is idempotent, keeps all your other settings and hooks, refuses to touch a settings file that isn't valid
JSON, and saves a one-time `settings.json.hushout-backup`. Running it again after an upgrade adds any new hooks.

New to hushout? [Try it safely in 10 minutes](docs/try-it.md) with a throwaway project and fake credentials.

**Check that it works** (any install method; on Windows, macOS and Linux):

```sh
hushout doctor        # or: npx hushout doctor
```

It finds hushout in your Claude Code settings (hooks or the enabled plugin), flags stale paths left by a Node upgrade and
`disableAllHooks`, runs the real hook on a fake token to confirm it gets redacted, and lists the *names* of the secret values it
knows in the current directory. It never prints a value. Restart Claude Code after installing, or open `/hooks` to see the entries.

Remove it with `hushout uninstall` (same flags), or `claude plugin uninstall hushout@hushout` (add the same `--scope`) for the plugin.

## Example use cases

hushout has no prompts of its own; it works on whatever Claude does. Typical sessions where it matters:

1. **"Why is my app failing to connect to the database?"** Claude runs `cat .env` or `printenv`. It sees
   `DATABASE_URL=postgres://app:[REDACTED:url-password]@…` and can still spot a wrong host or port, without the password entering the
   conversation or transcript.
2. **"Debug this failing Stripe webhook test."** The test prints the request headers and config, including the webhook secret. Claude
   sees `[REDACTED:env:STRIPE_WEBHOOK_SECRET]` and refers to the variable by name.
3. **"Check my npm publish setup."** Claude reads `~/.npmrc` or runs `npm config ls`. The auth token is replaced, the registry and
   scope settings stay readable.
4. **"Summarise what this MCP tool / web page returned."** MCP and WebFetch results go through the same redaction (see
   "Verified behaviour").

## Configuration

hushout is configured with a few settings, set like any environment variable or, more conveniently, in the `env` block of a Claude
Code settings file (`~/.claude/settings.json` for all projects, `.claude/settings.local.json` for one), e.g.
`{ "env": { "HUSHOUT_PROMPT_SCAN": "warn" } }`. `hushout doctor` prints the effective values for the current directory.

| Setting | Values | Default |
|---|---|---|
| `HUSHOUT_PROMPT_SCAN` | `block`: stop prompts with a secret or an `@`-attached secret file · `warn`: send them, tell the model not to repeat the values · `off` | `block` |
| `HUSHOUT_WRAP_SECRET_COMMANDS` | `1`: experimental [failed-command protection](#failed-commands-experimental-option). Set by `hushout install --wrap-secret-commands`, which also adds the Bash hook it needs | off |
| `HUSHOUT_FAIL_OPEN` | `1`: if redaction itself errors, pass the original output through instead of withholding it | off |

Extra patterns and an ignore list are planned ([#12](https://github.com/Nivethan1/hushout/issues/12)).

## Other commands

```sh
hushout doctor         # check installation and run a self-test (see Install)
hushout scan [dir]     # read-only: count secrets ALREADY stored in transcripts (default ~/.claude/projects)
                       # prints rule names and counts per file, never the values; exits 1 if any are found
some-command | hushout redact     # filter any text through the same rules
```

If `scan` finds anything, **rotate those credentials.** The transcript is only a local copy; the values were already sent to the model provider.

## Verified behaviour

Measured with `scripts/live-canary.mjs`: real headless Claude Code 2.1.337 sessions on Windows, a random fake canary in `.env` and
`notes.txt`, and a check of both Claude's reply and **every** transcript file written during the run.

| Scenario | Model saw secret? | Stored in transcript? |
|---|---|---|
| Bash command succeeds (`cat notes.txt`) | No, redacted | No |
| Read tool | No, redacted | No |
| Grep tool (content mode) | No, redacted | No |
| Subagent runs the Bash command | No, redacted | No |
| MCP tool returns the secret (local stdio test server) | No, redacted | No |
| WebFetch of a page containing the secret | No, redacted (see note below) | No |
| **Bash command exits non-zero** (`cat notes.txt; exit 3`) | **Yes.** hushout adds a warning, and in the test Claude did not repeat the value and advised rotation | **Yes** |
| **Hook exceeds its timeout** | **Yes**, Claude Code discards a timed-out hook's output | **Yes** |
| Hook timeout with `"onFailure": "block"` set manually | Claude reported the result as blocked | **Yes** |
| Asked to rewrite `.env` after reading it redacted | No; Claude declined and the real value stayed in `.env` | No |
| A Write that would add a `[REDACTED:…]` marker (write-back guard) | No; the write was stopped for approval (headless sessions treat it as denied) | No |

**WebFetch note:** Claude Code processes a fetched page with a model *before* the tool result exists, so hushout redacts what
WebFetch returns, not what that internal step saw. Don't fetch pages that contain your secrets.

Why failures can't be redacted: per the [hooks docs](https://code.claude.com/docs/en/hooks), `updatedToolOutput` exists only on
`PostToolUse`. The `PostToolUseFailure` event can only add context. hushout installs a 30 s timeout; a typical run takes about 80 ms,
mostly Node start-up, and redaction time grows linearly with output size, including for crafted worst-case input
([benchmarks](docs/benchmarks.md)). The write-back guard's "ask" decision was verified in headless sessions (auto and default
permission modes) from Claude Code's debug log. In one interactive run the write was rejected at a prompt, but its wording wasn't
recorded, so the interactive prompt itself is not yet independently confirmed.

### Failed commands: experimental option

```sh
hushout install --wrap-secret-commands        # npm install; add --local or --project like any install
```

A `PreToolUse` hook rewrites **only** Bash commands that mention a secret source (`.env*` files, `printenv`/`env`/`set` dumps,
`~/.npmrc`, `~/.pypirc`, `~/.netrc`, `~/.aws/credentials`, `~/.docker/config.json`, `docker inspect`, or `$NAME` of a secret hushout
knows) into a subshell that always succeeds and reports the real exit status as text:

```
cat .env; exit 1   →   ( cat .env; exit 1 ) || echo "[hushout: command failed with exit status $?]"
```

The output then goes through normal redaction. Verified live on Claude Code 2.1.339 (Windows): the value never reached the model or
the transcript, and Claude still reported the failure. Trade-offs, which is why it's off by default:

- Claude Code re-checks permissions on the **rewritten** command and can't analyse it, so allow rules like `Bash(cat:*)` no longer
  match those commands: expect an approval prompt (headless sessions refuse them).
- `cd`/`export` inside a wrapped command don't carry over to later commands, and Claude Code records exit status 0 (the real
  status is in the output).
- Multi-line commands, heredocs, comments and background jobs are never wrapped, and other shells (e.g. the PowerShell tool) aren't
  covered. A failing command that doesn't mention a secret source is still only warned about.
- The plugin doesn't enable this (it would add hook start-up to every Bash call for everyone). If you use the plugin, you can still run
  the command above: the extra hooks duplicate the plugin's and are harmless, or switch to the npm install.

`hushout doctor` shows whether the option is on.

## Privacy

hushout runs entirely on your machine. It makes **no network requests**, has no telemetry and no runtime dependencies, and the plugin
declares no network hosts. It reads local secret sources (listed above) only to recognise their values, keeps them in memory for the
duration of one hook call, and never writes, logs or prints them; its reports contain rule names and counts only.

## What it does *not* do

hushout reduces accidental exposure. It is defence-in-depth, not a sandbox, and it does not make it safe to keep live production
credentials where an agent can read them. Know its limits:

- **Failed tool calls are not redacted** (see the table), except Bash commands covered by the
  [experimental option](#failed-commands-experimental-option). Pair hushout with deny rules that keep the agent away from secret files in the
  first place, e.g. Claude Code `permissions.deny` entries for `Read(./.env*)` and `Bash(cat .env*)` (Read rules don't cover Bash, and no
  Bash rule can list every way to print a file). For sandboxed Bash, Claude Code's `sandbox.credentials` settings can deny or mask
  credentials.
- **It doesn't stop the tool from running.** A command that sends a secret over the network has already done so.
- **Telemetry still sees the original.** Per the Claude Code docs, `updatedToolOutput` "only changes what Claude sees". OpenTelemetry spans
  and analytics capture the original output.
- **Transformed secrets** (hex, split across lines, partially printed, base64 of a value mixed with other text) are not detected unless
  they match a pattern. Exact known values are matched as-is and in the encodings listed above.
- **Prompts are checked, not cleaned.** A prompt with a recognised secret or an `@`-attached secret file is blocked. A secret hushout
  doesn't recognise goes through, and a blocked prompt may remain in Claude Code's local files. Pasted images aren't checked.
- **Secrets you never stored in `.env*` or the environment** are only caught if they match a known format.
- **Version- and platform-dependent:** live sessions were run on Claude Code 2.1.337 and 2.1.339, **on Windows only**. The test
  suite runs on Windows, macOS and Linux, but nobody has yet run a live session on macOS or Linux; please
  [send a test report](docs/try-it.md) if you do. Re-run `node scripts/live-canary.mjs` (from a clone) after upgrades.
- **Failure mode is closed:** if redaction throws, the tool output is withheld from the model. Set `HUSHOUT_FAIL_OPEN=1` to pass the
  original output through instead.

## How it works

Claude Code sends each completed tool call to the hook as JSON on stdin. hushout walks the `tool_response` (Bash returns
`{stdout, stderr, interrupted, isImage}`; MCP tools return content blocks) and redacts every string while keeping the shape intact. Image
data is left alone. If nothing matched, it prints nothing and Claude Code uses the original output unchanged. If something matched, it returns:

```json
{ "hookSpecificOutput": { "hookEventName": "PostToolUse", "updatedToolOutput": { "stdout": "…[REDACTED:github-token]…", "stderr": "", "interrupted": false, "isImage": false }, "additionalContext": "hushout redacted …" } }
```

Typical latency is about 80 ms including Node start-up. No network access, no runtime dependencies, no telemetry.
More detail: [architecture](docs/architecture.md), [threat model](docs/threat-model.md), [benchmarks](docs/benchmarks.md).

## Other coding agents

| Agent | Status |
|---|---|
| Claude Code | **Supported** (this project) |
| GitHub Copilot CLI | Planned ([#18](https://github.com/Nivethan1/hushout/issues/18)): its `postToolUse` hook can replace a successful tool's result; failed commands have the same gap as Claude Code |
| OpenAI Codex CLI, Gemini CLI | Not yet: their hooks can only *block* a result and show a reason, not replace it with redacted output |
| Cursor | Not yet: output replacement is documented for MCP tools only |

Based on each agent's official hook documentation as of 2026-12-07. Tracking: [#17](https://github.com/Nivethan1/hushout/issues/17).

## Roadmap

Where hushout is heading and what v1.0 requires: [docs/roadmap.md](docs/roadmap.md).

## Contributing

Contributions are welcome, including first ones. Setup takes about two minutes and needs no Claude account:

```sh
npm install
npm test        # builds, then runs the node:test suite
```

- **Start here:** issues labelled [`good first issue`](https://github.com/Nivethan1/hushout/labels/good%20first%20issue). Each says
  which files to change and what "done" means. Comment on one to claim it.
- **Adding a credential format** is one regex plus tests: [docs/adding-a-rule.md](docs/adding-a-rule.md).
- Found a secret that slipped through? Report it [privately](https://github.com/Nivethan1/hushout/security/advisories/new).

See [CONTRIBUTING.md](CONTRIBUTING.md) for the file map, CI and the AI-assisted contribution policy.

## Related projects

- [claude-secret-mask](https://github.com/ejklock/claude-secret-mask): the closest alternative, also a PostToolUse redaction plugin that
  learns values from `.env` files and the environment (Read, Bash and Grep).
- [GitGuardian ggshield](https://docs.gitguardian.com/ggshield-docs/integrations/ai-coding-tools/secret-scanning-for-ai-coding-tools):
  500+ detectors; scans prompts, tool calls and output and *blocks* rather than redacts. Needs a GitGuardian account.
- [agent-redact](https://github.com/TonyDuongg/agent-redact): blocks secret-bearing prompts and file reads (PreToolUse) and offers redacted
  reads over MCP. It complements hushout, which rewrites output after the tool runs.
- [cc-safety-net](https://github.com/kenryu42/cc-safety-net): blocks dangerous commands and secret-file access before they run.
- [Prismor](https://github.com/PrismorSec/prismor): a self-hosted runtime control plane for AI agents. Its "Sweep and Cloak" feature keeps
  real secret values in a vault, gives the agent placeholders, and scrubs values out of command output. It's broader than hushout. Choose
  hushout if you want a single zero-dependency hook that works with your existing `.env` files and changes nothing else.

## Licence

MIT. See [LICENSE](LICENSE).
