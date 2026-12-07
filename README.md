# hushout

**Redact secrets from AI coding-agent tool output before the model sees them.**

Coding agents run commands like `env`, `cat .env.local`, `npm config ls` or `docker inspect`, and the output (often containing live
API keys) goes straight into the model's context and the session transcript. Blocking risky commands up front can't cover every case:
secrets show up in stack traces, logs, test output and config dumps.

hushout is a [Claude Code](https://code.claude.com/docs/en/hooks) **PostToolUse hook** that rewrites tool output *after* the tool runs
and *before* the model reads it.

> **Important limitation:** Claude Code only lets hooks replace the output of tool calls that **succeed**. If a command fails (e.g. a
> Bash command exits non-zero), its output reaches the model unredacted. hushout can then only warn. See [Verified behaviour](#verified-behaviour).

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
   Their **URL-encoded** and **base64/base64url** forms are redacted too (base64 only for values of 8+ characters, so short strings
   can't match by chance). Other encodings (hex, base64 of a value combined with other text) are not covered.
2. **Known credential formats:** private keys, Anthropic, OpenAI, GitHub, GitLab, AWS, Stripe, Slack, Google, npm, Supabase secret keys, JWTs,
   passwords in connection URLs, HTTP Basic credentials (`Authorization: Basic …`) and Docker `config.json` `auth` values (only when
   they decode to `user:password`), and `*_SECRET=`/`*_TOKEN=`-style assignments.

Values that are public by name (`*_PUBLISHABLE_KEY`, `*_URL`, `*_HOST`, …) and ordinary config (`NODE_ENV=production`, ports, paths) are
left alone. The test suite includes false-positive cases found by running hushout on real transcripts.

The model is also told (via `additionalContext`) that the markers are intentional, and that it should refer to the values by variable name.

## Install

Requires Node.js 22+ (on your `PATH`) and Claude Code.

**As a Claude Code plugin** (Claude Code 2.1.275+):

```sh
claude plugin install hushout --marketplace Nivethan1/hushout
```

On versions without `--marketplace`, add the marketplace first:
`claude plugin marketplace add Nivethan1/hushout` then `claude plugin install hushout@hushout`.

The plugin runs the compiled hook from this repository (`dist/src`, checked in CI against the source). It makes no network calls.

**Or from npm:**

```sh
npm install -g hushout
hushout install            # adds the hook to ~/.claude/settings.json (all projects)
# or: hushout install --project   (.claude/settings.json, shared with your team)
#     hushout install --local     (.claude/settings.local.json, just you, this project)
```

It registers two hooks: `PostToolUse` (redacts) and `PostToolUseFailure` (warns, see below). Restart Claude Code, or open `/hooks` to
confirm the entries. `install` is idempotent, keeps all your other settings and
hooks, refuses to touch a settings file that isn't valid JSON, and saves a one-time `settings.json.hushout-backup`.

Remove it with `hushout uninstall` (same flags).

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

## Other commands

```sh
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

**WebFetch note:** Claude Code processes a fetched page with a model *before* the tool result exists, so hushout redacts what
WebFetch returns, not what that internal step saw. Don't fetch pages that contain your secrets.

Why failures can't be redacted: per the [hooks docs](https://code.claude.com/docs/en/hooks), `updatedToolOutput` exists only on
`PostToolUse`. The `PostToolUseFailure` event can only add context. hushout installs a 30 s timeout (typical run: under 100 ms) to make
timeouts unlikely. Other tools (MCP servers, WebFetch) go through the same shape-preserving code path but haven't been live-tested yet.

## Privacy

hushout runs entirely on your machine. It makes **no network requests**, has no telemetry and no runtime dependencies, and the plugin
declares no network hosts. It reads local secret sources (listed above) only to recognise their values, keeps them in memory for the
duration of one hook call, and never writes, logs or prints them; its reports contain rule names and counts only.

## What it does *not* do

hushout reduces accidental exposure. It is defence-in-depth, not a sandbox, and it does not make it safe to keep live production
credentials where an agent can read them. Know its limits:

- **Failed tool calls are not redacted** (see the table). Pair hushout with deny rules that keep the agent away from secret files in the
  first place, e.g. Claude Code `permissions.deny` entries for `Read(./.env*)` and `Bash(cat .env*)`.
- **It doesn't stop the tool from running.** A command that sends a secret over the network has already done so.
- **Telemetry still sees the original.** Per the Claude Code docs, `updatedToolOutput` "only changes what Claude sees". OpenTelemetry spans
  and analytics capture the original output.
- **Encoded or transformed secrets** (base64, split across lines, partially printed) are not detected unless they match a pattern.
- **Secrets you never stored in `.env*` or the environment** are only caught if they match a known format.
- **Version-dependent:** the results above are for Claude Code 2.1.337. Re-run `node scripts/live-canary.mjs` (from a clone) after upgrades.
- **Failure mode is closed:** if redaction throws, the tool output is withheld from the model. Set `HUSHOUT_FAIL_OPEN=1` to pass the
  original output through instead.

## How it works

Claude Code sends each completed tool call to the hook as JSON on stdin. hushout walks the `tool_response` (Bash returns
`{stdout, stderr, interrupted, isImage}`; MCP tools return content blocks) and redacts every string while keeping the shape intact. Image
data is left alone. If nothing matched, it prints nothing and Claude Code uses the original output unchanged. If something matched, it returns:

```json
{ "hookSpecificOutput": { "hookEventName": "PostToolUse", "updatedToolOutput": { "stdout": "…[REDACTED:github-token]…", "stderr": "", "interrupted": false, "isImage": false }, "additionalContext": "hushout redacted …" } }
```

Typical latency is under 100 ms including Node start-up. No network access, no runtime dependencies, no telemetry.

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

- [agent-redact](https://github.com/TonyDuongg/agent-redact): blocks secret-bearing prompts and file reads (PreToolUse) and offers redacted
  reads over MCP. It complements hushout, which rewrites output after the tool runs.
- [cc-safety-net](https://github.com/kenryu42/cc-safety-net): blocks dangerous commands and secret-file access before they run.
- [Prismor](https://github.com/PrismorSec/prismor): a self-hosted runtime control plane for AI agents. Its "Sweep and Cloak" feature keeps
  real secret values in a vault, gives the agent placeholders, and scrubs values out of command output. It's broader than hushout. Choose
  hushout if you want a single zero-dependency hook that works with your existing `.env` files and changes nothing else.

## Licence

MIT. See [LICENSE](LICENSE).
