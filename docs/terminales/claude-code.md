# Claude Code through the gateway

Conformance with Claude Code's official gateway protocol, read in full on
2026-08-30. It is the reference
terminal: the passthrough meets 10 of the protocol's 12 requirements by
construction, with a test.

## What you need

- `claude` on the PATH.
- **An Anthropic API key** (`ANTHROPIC_API_KEY`, or `ANTHROPIC_AUTH_TOKEN` /
  `apiKeyHelper`): this is the case where there is a per-token invoice. By
  default the gateway **measures** there: its TTL reduction only saves if Claude
  Code asks for the one-hour cache, and on an API key it asks for the
  five-minute one unless you set `promptCacheTtl` to `1h` in its configuration.
  With a claude.ai login the routing works too — the official docs sanction it:
  the login is still the active credential and "its usage limits and billing
  apply" [V] — but there is no per-token invoice there: the gateway meters it at
  list-price equivalent and never credits it any saving.
- `bvsala` installed. Open core: with no keys the gateway starts in Community mode (free, zero telemetry: it measures every request, and one lever is on by default, cache TTL tuning); `BIVELIO_SERVICE_KEY` only adds the cloud dashboard (see [README](README.md)).

## Wrapper: `bvsala claude` (recommended)

```bash
# export BIVELIO_SERVICE_KEY=bvk_…  # OPTIONAL: only adds the cloud dashboard; uncomment it with your real key (without it: Community mode)
bvsala claude                    # every argument is passed as is: bvsala claude -p "hello"
```

It starts the gateway on an **ephemeral port**, launches `claude` with
`ANTHROPIC_BASE_URL=http://127.0.0.1:<port>` in its environment, inherits your
whole terminal (the TUI works as is) and shuts the gateway down when `claude`
exits. It writes no configuration. It does not touch credentials: `Authorization`
/ `x-api-key` are forwarded whole.

**Use the wrapper for everyday work.** The gateway it starts lives exactly as
long as that `claude` session, so there is never a session pointed at a gateway
that is not there. That is the one failure the manual setup below can produce:
a fixed `ANTHROPIC_BASE_URL` with the gateway switched off leaves Claude Code
retrying for minutes (see [If Claude Code keeps retrying](#if-claude-code-keeps-retrying)).
Each `bvsala claude` has its own gateway, so several terminals at once work too.

## Manual: `ANTHROPIC_BASE_URL`

If you prefer one shared gateway on a fixed port (to see several terminals in a
single log, for example):

```bash
bvsala gateway                                       # window 1: http://127.0.0.1:8402
ENABLE_TOOL_SEARCH=true ANTHROPIC_BASE_URL=http://127.0.0.1:8402 claude   # window 2 — NO /v1
```

Claude Code appends `/v1/messages` on its own. No trailing slash.

**The gateway has to be running before `claude` starts, and for as long as it
runs.** Do not put a bare `export ANTHROPIC_BASE_URL=http://127.0.0.1:8402` in
your shell profile, or in the `env` block of Claude Code's `settings.json`: the
day the gateway is not up (its window was closed, the machine restarted), every
session fails after minutes of retries. If you want the variable set for you,
set it only while the gateway answers. In `~/.zshrc` or `~/.bashrc`:

```bash
# Route Claude Code through the bvsala gateway only while it is running.
claude() {
  if curl -fsS -m 1 -o /dev/null http://127.0.0.1:8402/_bvsala/v1/status 2>/dev/null; then
    ANTHROPIC_BASE_URL=http://127.0.0.1:8402 ENABLE_TOOL_SEARCH="${ENABLE_TOOL_SEARCH:-true}" command claude "$@"
  else
    echo "bvsala gateway is not running on :8402 - starting claude without it (not metered)" >&2
    command claude "$@"
  fi
}
```

The check is a one-second request to the gateway's own status route on this
machine; with the gateway down it fails at once and `claude` starts directly
against the provider, unmetered, with a line that says so. It is made when a
session starts: a gateway stopped in the middle of a session still breaks that
session (start it again on the same port and the session recovers on its next
retry). The wrapper does not have that problem.

**`ENABLE_TOOL_SEARCH=true` only matters on Claude Code older than v2.1.304.**
From v2.1.304 tool search is on by default behind a gateway and the variable is
not needed; the official documentation says it in these words: "Tool search is
on by default behind the gateway […] Before v2.1.304, tool search was off behind
a gateway unless `ENABLE_TOOL_SEARCH` was `true`, `auto`, or `auto:N`"
([Tool search through an LLM gateway](https://code.claude.com/docs/en/mcp#tool-search-through-a-gateway),
read on 2026-12-14). On an older version it is worth setting: with a base URL
that is not the official one, those versions put ALL the tool definitions (the
ones from your MCP servers included) in the cached prefix of every request.
Measured on 2026-09-09, on the Claude Code of that date, on a setup with 226 MCP
tools: 450 KB per request, 66 % of the bytes and 25 % of the day's bill. The
gateway forwards the beta header, the `defer_loading` fields and the
`tool_reference` blocks intact, so the search works through it on any version.
`bvsala claude` sets `ENABLE_TOOL_SEARCH=true` by itself, which is harmless on a
current version; if you already have the variable set (`false`, `auto`,
`auto:N`), your value is respected.

## Checking that it works

**With `bvsala claude` (the wrapper), the check is the summary it prints on
exit** (and your dashboard, if you set `BIVELIO_SERVICE_KEY`): the per-request
log is silent by default — printing it wrote over Claude Code's TUI (the words
landed on top of the dialogs). The summary says how many requests it metered,
what they cost at list price and what the levers saved; with a claude.ai login,
or on an API key with the five-minute cache, that is $0.00 and the line says
why. For one line per request, `BVSALA_GATEWAY_LOG=1 bvsala claude`.

With a plain `bvsala gateway` (two terminals), the log is the check, in this
order:

```
2026-12-14T17:14:51.126Z [gateway] HEAD /api/hello → 200
2026-12-14T17:14:52.480Z [gateway] POST /v1/messages  · <model> · $0.001234 (in 120, cache↑49268 (1h 49268) cache↓43430, out 8) · session 1a2b3c4d · agent 9f8e7d6c
```

Since 1.2.9 every line starts with the time of the request (UTC) and, when
Claude Code sends them, ends with the first eight characters of its session id
and of the subagent's id, so that with several agents in parallel you can tell
whose each request is and when it happened. The credential is never printed.

The `HEAD /api/hello` is the liveness probe Claude Code sends before the first
call. The line with a `$` is the metered inference. `cache↑` is everything the
provider wrote to the cache in that request, and the `(1h …)` part, which only
appears when it is not zero, is how much of it was written at the one-hour TTL.
You will see it when Claude Code asks for the one-hour cache: with a claude.ai
login, or on an API key with `promptCacheTtl` set to `1h`. On an API key with
the default configuration Claude Code asks for the five-minute cache, the line
carries `cache↑` alone and the TTL lever has nothing to lower. When the client
does ask for one hour on an API key, the lever lowers the write to five minutes
only where a large part of the prompt is being written anyway (session start,
compaction); a chained turn travels untouched.

## Prices, install plan and cost per session, from inside Claude Code (optional MCP server)

`bvsala mcp` is a read-only MCP server on stdio. Register it once:

```bash
claude mcp add bvsala -- bvsala mcp --port 8402  # once
# with no global install: claude mcp add bvsala -- npx -y @bivelio/savings-layer mcp --port 8402
```

Since 1.2.12, three of its tools work **with no gateway and no network** (an older
`bvsala mcp` does not have them):

- `price_lookup`: the last published list price of a model on record in the price
  catalog bundled with the package, in USD per million tokens, with the catalog's
  date. It may not be today's price, and some entries are retired models with their
  last published price. A later price the catalog already has comes in `nextPrice`,
  with its first day. For another day it gives a price only when the catalog can
  back it; most models have no price history there, and the answer is then
  `unknown_that_day`. A dated snapshot with no row of its own is priced as its
  model, and the answer says so. A list price, not your invoice; a price you set by
  hand in `BVSALA_PRICES_FILE` is not read.
- `install_plan`: what `npx @bivelio/savings-layer init` would set up in a
  JavaScript or TypeScript project: the same JSON as `init --json`, with warnings
  worded for this tool, plus the command that applies it, for you to run. It reads
  only `package.json` files (not a link to a file with another name), quotes
  nothing from them but version numbers, and checks whether some other files exist.
  It says whether each key is set in the MCP server's environment, never its value:
  a key you keep only in a `.env` file shows as not set, because it never opens
  one. It writes, installs and runs nothing.
- `terminal_recipe`: the configuration that routes one terminal through the
  gateway on a given port, as `bvsala doctor` prints it, without detecting or
  probing anything.

The other three read the metadata of a gateway you run on a fixed port: its
status, the cost per Claude Code session and the tool-output compaction
decisions, and nothing else (no prompt, no answer, no request id):

```bash
bvsala gateway                                   # window 1, fixed port 8402
```

Then ask Claude Code for "the cost per session from bvsala" (the tool is
`session_costs`). Since 1.2.9 it counts **every inference request that went
through that gateway**, with nothing to configure in Claude Code; the figures
are a rolling window of recent traffic (the tool's own note says how many
requests and minutes), grouped by cost basis and never added across bases. It
is not your whole bill.

Two limits, said plainly:

- **It reads one gateway, by port.** `bvsala claude` starts its own gateway on
  an ephemeral port for each session, so the MCP server has no fixed port to
  read there: for cost per session over MCP, use the shared `bvsala gateway`
  above (with the guarded function of the manual section). With the wrapper,
  the cost of the session is the summary it prints on exit.
- **A gateway older than 1.2.9** only counts requests sent with the header
  `x-bvsala-report: 1`, which Claude Code does not send by default, so the tool
  came back empty. Its note now says so and gives the two ways out: update
  bvsala, or launch Claude Code with
  `ANTHROPIC_CUSTOM_HEADERS="x-bvsala-report: 1"`.

## Model discovery (optional, API key only)

```bash
CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1 bvsala claude
```

With the flag, Claude Code asks the gateway for `GET /v1/models?limit=1000`
(3 s timeout, credential in `Authorization` **and** `x-api-key`) and filters ids
that contain "claude"/"anthropic" [V]. The passthrough serves it by construction
(api.anthropic.com answers `{data:[{id,display_name}]}`) and "From gateway"
should appear in `/model`.

Honesty about its status: the passthrough of `GET /v1/models` **has a test** (it
passes whole and is not billed); the validation by hand with an API key is
pending (S3 §1.2). And the only credential sources for discovery are
`ANTHROPIC_AUTH_TOKEN`/`apiKeyHelper` and `ANTHROPIC_API_KEY`: a claude.ai login
is **not** a source, so on a pure subscription the client writes
`[gatewayDiscovery] skipped` and does not even ask.

## The typical pitfall

1. **`/v1` in the base URL.** `ANTHROPIC_BASE_URL=http://127.0.0.1:8402/v1` gives
   `[gateway] POST /v1/v1/messages → 404` and Claude Code reports a generic
   error. No `/v1`.
2. **The 300 s watchdog.** On connections through `ANTHROPIC_BASE_URL` Claude
   Code cuts a stream with no bytes for 300 s (the only value the official docs
   document today). On the normal path the gateway does not buffer and forwards
   the pings as bytes, so it does not trip. Only under
   `BVSALA_GATEWAY_COALESCE=1` (off by default) does a twin request wait for the
   primary to finish, and a primary longer than 300 s would kill it — this is
   identified in S3 §1.1 and it is not turned on by default until it is fixed.
3. **Redirects.** Any 3xx on the base URL is a discovery failure by the client's
   design; the gateway forwards the 3xx instead of following it with your
   credential (`redirect: "manual"`, verified).

## If Claude Code keeps retrying

Three different failures look alike from inside Claude Code: it retries on its
own (ten times by default, `CLAUDE_CODE_MAX_RETRIES`) and only then shows the
error. The first two were reproduced on 2026-12-14 with Claude Code 2.1.346; the
third with a fake provider that never answers.

| What you see | What is happening | Fix |
|---|---|---|
| about three minutes of retries, then `API Error: Connection refused` with `ECONNREFUSED` — nothing mentions bvsala | `ANTHROPIC_BASE_URL` points at a local port where **no gateway is running**. Nothing was sent to the provider and nothing was billed | start the gateway on that port (`bvsala gateway --port 8402`), or `unset ANTHROPIC_BASE_URL`. To stop it happening again, use `bvsala claude`, or the guarded function above |
| about three minutes of retries, then `API Error: 502` with `bvsala gateway: upstream unreachable` | the gateway is running but **its upstream is not answering**: a proxy of yours given with `--upstream` or `BVSALA_GATEWAY_UPSTREAM` is down, or there is no network | bring that proxy back; the open sessions recover on their next retry, with no need to restart the gateway. Without a proxy of your own, check the connection |
| `API Error: 504` with `bvsala gateway: upstream timed out after 600 s` | the upstream **accepted the request and then sent nothing** for the whole waiting time, so the gateway stopped waiting. The provider did not cut anything; nothing says whether it billed the work it had started | retry. If your provider legitimately takes longer than ten minutes without sending a byte (a long non-streamed answer, or a proxy that sends no pings), raise the limit with `BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS` (below) |

### How long the gateway waits for the provider

`BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS` is how long the gateway waits, in
milliseconds, both for the provider's response headers and between two chunks of
a response. **The default is `600000` (600 s, ten minutes)**, which is what the
official Anthropic SDK waits; `0` removes the limit. A value that is not a whole
number of milliseconds stops the gateway before it starts, with a message.

```bash
BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS=1800000 bvsala claude    # 30 minutes
```

Up to 1.2.8 the gateway set no time of its own and Node's default applied: 300 s,
half of what the SDK waits, so a request that would have succeeded without the
gateway was cut at five minutes with a `502 upstream unreachable` that blamed
the provider. A stream that keeps sending bytes (Anthropic sends pings) is never
cut by this limit, whatever its total length: the clock restarts with every
chunk. When the wait runs out the answer is a `504` if nothing had been sent to
the client yet; if the stream had already started, the connection is cut (the
client sees an incomplete response, never a false ending) and the log says
`upstream timed out after N s without data`, not "the provider cut the answer".

### The shape of the gateway's own errors

An error the **gateway** produces (the 502 and 504 above, and a 400 for a
request target it cannot forward) has, since 1.2.9, the error shape of the API
the route speaks, so Claude Code and the SDKs show one readable sentence instead
of a raw body:

```json
{"type":"error","error":{"type":"api_error","message":"bvsala gateway: upstream unreachable - http://127.0.0.1:4000 refused the connection, so nothing reached the provider. Check that it is running (or the gateway's --upstream) and retry. (cause: connect ECONNREFUSED 127.0.0.1:4000)"}}
```

On `/v1/messages` that is Anthropic's shape (`api_error`, or `timeout_error` on
a 504); on OpenAI-style routes it is `{"error":{"message","type","param","code"}}`
and on Gemini routes `{"error":{"code","message","status"}}`. **If you parsed the
old body, this is a change:** up to 1.2.8 it was
`{"error":"bvsala gateway: upstream unreachable","detail":"…"}`; the `detail`
field is gone and `error` is now an object. The message always starts with
`bvsala gateway:`, and the status codes are the same except that a timeout is
now 504 instead of 502. Errors that come **from the provider** (429, 500, 529,
with their `retry-after`) are forwarded byte for byte, as always.

### What the gateway prints when it starts

By default the start-up banner is two lines: where it listens and what it does
(with no keys: it measures every request on this machine, and on a Claude or
ChatGPT subscription it only measures). In `bvsala gateway` the second line ends
with the command to point Claude Code at it. `bvsala gateway --verbose`, or
`BVSALA_GATEWAY_LOG=1` with any command, prints the full detail: one line per
lever with its state and the variable that changes it, and the upstream timeout
when it is not the default. A warning, and the state of anything you set
yourself, is always printed.

`bvsala doctor` checks the first case for you: if `ANTHROPIC_BASE_URL` is set in
the shell where you run it and points at this machine, it asks that port for the
gateway's status and, when nothing answers, says so at the top of its report
with the fix in one line. It only probes this machine, and it prints the origin
of the URL, never credentials in it.

If `unset ANTHROPIC_BASE_URL` does not hold (the variable is back in every new
terminal), it is being exported somewhere: look in your shell profile
(`~/.zshrc`, `~/.bashrc`, `~/.profile`) and in the `env` block of
`~/.claude/settings.json`.

## A model that is "not metered"

The gateway prices each request from a catalogue of official list prices that
ships inside the package. A model that is not in it is forwarded untouched and
reported as `not metered: model "…" has no list price in the catalog`: nothing
breaks, but its cost does not appear. Since 1.2.9 the tokens the provider
reported are not lost: the log line carries them (`provider usage kept: in …,
out …`) and so does the local report of a request sent with `x-bvsala-report: 1`
(a `usage` object next to `"report": null`).

Since 1.2.9 the catalogue has `claude-haiku-5-5`, with both of its official
prices: one for prompts of up to 100,000 tokens and a higher one above that.
**The gateway applies the one that matches each request**, from the prompt
length the provider reports in its usage (fresh input plus cache reads plus
cache writes): above 100,000 tokens the whole request is priced at the higher
rate. The TypeScript SDK does not have the provider's count when it prices a
call, so it uses the lower rate for this model; on prompts over 100,000 tokens
its figure for `claude-haiku-5-5` is below the invoice, never above.

For a model released after your version of the package, you can set the price
yourself in a local file (`BVSALA_PRICES_FILE`) until the next release brings
its row: see [A model the catalogue does not have yet](README.md#a-model-the-catalogue-does-not-have-yet).
The gateway says at start-up that the file is in use (and anything wrong with
it), and each request priced that way is marked: its log line ends with `priced
by you (BVSALA_PRICES_FILE), not a verified list price: estimated, no saving
credited`, its report has `basis: "estimated"` and `priceSource: "user"`, and no
lever credits a saving on it. A figure you typed measures your cost; it never
becomes a measured saving.

## What does NOT go through the gateway (an honest warning)

The measurement promise is "all the **inference** traffic", not "all the
traffic": **fast mode and WebFetch's safety check go straight to
api.anthropic.com by the client's design** [V]. That spend does not appear on
your dashboard and cannot be computed from the gateway. The contract is an open
list that grows with every Claude Code release; BV-SALA repeats the `bvsala
claude` smoke test against each new version.

The `x-claude-code-session-id` / `agent-id` / `parent-agent-id` headers arrive
in real traffic and are forwarded to the provider untouched. In addition, the
gateway READS the first two and, if they have the shape of an identifier,
attaches their value (`sessionId`, `agentId`) to the usage record it sends to
BiVelio (only with `BIVELIO_SERVICE_KEY`; with no key nothing is sent): this is
what splits the cost per session and per subagent on the dashboard. They are the
ids Claude Code already puts in its own requests, not a person and not content;
`parent-agent-id` is not read. The full list of what travels is in
LICENSE-CLOUD.md §5.

## BYOK note and wording

BV-SALA mode is a **supported configuration of the unmodified binary**, never
"approved by Anthropic" ("Anthropic doesn't endorse, maintain, or audit
third-party gateway products" [V]). Savings are credited only on API-key usage;
the gateway persists no credential, whatever it is.
