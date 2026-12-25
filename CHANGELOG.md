# Changelog

## 1.2.13 — 2026-12-25 — the paper's official version is on arXiv, and the README says how to connect both MCP servers

No code changes: the SDK, the `bvsala` gateway and the Python client behave as in
1.2.12. Only the text of the package pages and of the guides shipped in the package
changes. Upgrading from 1.2.12, there is nothing to change in your code.

### Documentation

- **The paper's official version is arXiv:2612.39856 [cs.AI].** The README's links
  to the paper now go to [arxiv.org/abs/2612.39856](https://arxiv.org/abs/2612.39856).
  It is a preprint. [Zenodo v2.3-r1](https://doi.org/10.5281/zenodo.24278852)
  (DOI 10.5281/zenodo.24278852) keeps the same text.
- **New README section, "Connect an MCP client".** It gives the two read-only MCP
  servers, which need no account and no key: the remote one at
  `https://mcp.untwice.com/mcp`, and the local one over stdio,
  `npx -y @bivelio/savings-layer@1.2.13 mcp`, with the tools of each and the command
  that adds each to Claude Code.
- **Revised guides under `docs/terminales/`.** 14 files of the per-terminal guides
  that ship in the npm package are revised.

The Python client is also 1.2.13, only so that npm and PyPI carry the same number.
Its code is the same as in 1.2.12; its version changes, and its PyPI page gets the
same README.

## 1.2.12 — 2026-12-18 — `bvsala mcp` answers with no gateway, Codex loads the savings-mode skill natively, and a Claude Code plugin

The Python client has no code changes. It is published as 1.2.12 with the rest, so npm and PyPI carry the same number.

### Added

- **`bvsala mcp` is useful before you run a gateway.** Three new read-only tools
  answer with no gateway and no network, so the first call from Claude Code, Codex,
  Cursor or VS Code already returns something:
  - `price_lookup`: the last published list price of a model on record in the price
    catalog bundled with the package, in USD per million tokens, with the catalog's
    date. It does not promise that it is today's price or that the provider still
    serves the model: some entries are retired models with their last published price.
    A model whose price the catalog records as ended comes back as `no_price_that_day`,
    with the first day without one (`since`).
    - For another day (`date`) it gives a price only when the catalog has one with
      dates that cover that day, or the day is between the catalog's version and today:
      `priced`, or `announced` for a price the provider has already announced. Most
      models have no price history in the catalog, so another day is
      `unknown_that_day` and comes with no price for it, only the dated prices on
      record, if any.
    - A dated snapshot with no row of its own is priced as its model, and `snapshot`
      says that the snapshot itself is not verified. Its date has to exist and not be in
      the future. Any other id, such as a `-latest` alias or a snapshot whose provider
      published another price for it, comes back as `not_in_catalog` with the reason and
      up to ten similar ids, and no price.
    - `priceBasis` says when the figure is a peak-hour rate (DeepSeek: off-peak is
      half), was converted from CNY (GLM) or is one region's rate (qwen-plus).
      `longPromptPrice` shows the long-prompt rate where the catalog has it, and whether
      `promptTokens` made it apply; where the catalog does not have it and you pass
      `promptTokens`, `longPromptRate` says so.
    - `inForce` gives the dates the catalog holds for that price, and `nextPrice` the
      price it already has for later, with its first day. A start date the catalog
      inferred says so in `fromBasis`.
    - It never reads `BVSALA_PRICES_FILE` and never adds premiums: a list price, not
      your invoice.
  - `install_plan`: what `npx @bivelio/savings-layer init` would set up in a
    JavaScript or TypeScript project (`dir`, and optionally `stack`, `provider` and
    `compaction`): the same JSON as `init --json`, with warnings worded for this tool,
    plus the command that applies it, for you to run. It reads only files that really
    are a `package.json` (a link to a file with another name is not read), quotes
    nothing from them but version numbers, and checks whether some other files exist.
    It says whether each key is set in the server's own environment, never its value: a
    key kept only in a `.env` file shows as not set, because it never opens one. It
    writes, installs and runs nothing, and does not take a network path.
  - `terminal_recipe`: the configuration that routes one of the 21 terminals and SDKs
    of `bvsala doctor` through a local gateway on a given port, exactly as `doctor`
    prints it, with configuration paths as `~/…`. It detects, reads and probes
    nothing.

  The three tools that read a running gateway (`gateway_status`, `session_costs`,
  `compaction_opportunities`) are unchanged and still take no arguments. `tools/list`
  now returns all six in one page, the three that need no gateway first, so a client
  that reads only the first page sees them all. The new ones take arguments with a
  closed schema, checked before anything runs; an invalid argument comes back as a tool
  error (`isError: true`) that says what is accepted, so the model can read it and
  correct itself. No tool changes anything.

- **A Claude Code plugin with the same skill.** `claude plugin install untwice --marketplace
  BiVelio/bivelio-savings-layer` installs `untwice`, which carries only the savings-mode
  skill: no program, hook, MCP server or binary. It lives in this repository
  (`plugins/untwice`, with `.claude-plugin/marketplace.json`) and is not part of the npm
  package: it adds nothing to it.
- **An entry for the official MCP registry.** `package.json` carries
  `mcpName: com.untwice.mcp/untwice` and `server.json` describes `bvsala mcp` (stdio, from
  npm) as "UnTwice (local, read-only)", so this version can be listed in the registry.

### Changed

- **`bvsala init` says that the free Measure plan sets only `BIVELIO_SERVICE_KEY`.** Its
  comments and its list of keys now say that `BIVELIO_LICENSE_KEY` is for paid plans: with
  a license key and `licenseServerUrl`, a layer that goes 72 hours without an answer from
  savings.bivelio.com fails every call with `LicenseError`, while the service key alone
  sends usage with no such dependency. The code it writes does not change.
- **`bvsala skill --codex` installs the savings-mode skill where Codex reads skills.**
  Codex reads skills from the open Agent Skills locations, so `--codex` now writes the
  same SKILL.md, byte for byte, to `~/.agents/skills/savings-mode/SKILL.md` (with
  `--project`, `.agents/skills` in the current directory). Use it with `$savings-mode`
  or pick it in `/skills`; restart Codex if it does not show. It does not overwrite a
  different copy without `--force`, and with `--project` it does not write through a
  symbolic link that leaves the project, as for Claude Code.
- **The AGENTS.md block is now `--codex --agents-md`.** Until 1.2.11, `--codex` added a
  marked block to `~/.codex/AGENTS.md` (with `--project`, `./AGENTS.md`). That block is
  still available, always on, with `bvsala skill --codex --agents-md`. Its text changed
  (the first paragraph, and the last line, which now names that command), so a block
  written by 1.2.11 or earlier counts as different content:
  `bvsala skill --codex --agents-md --force` updates it, and nothing outside its marks
  changes. `--agents-md` without `--codex` is an error and changes nothing.
- **The installer says when Codex has both the skill and the block.** The block is always
  in Codex's prompt, so whenever the skill is used, Codex gets the same instructions
  twice. If it finds both (`~/.agents/skills` or `./.agents/skills`, and
  `~/.codex/AGENTS.md` or `./AGENTS.md`), the installer says so and names the one to
  delete. It deletes nothing itself.
- **The skill no longer quotes figures.** Its first paragraph gave the share of spend and
  of tokens that model output takes in our own traffic, from a report that is not
  published. It now says where a subscription cap goes without figures.
- **The help and the docs now say that Codex reads skills**, and how
  `--codex` and `--codex --agents-md` differ.
- After `bvsala skill` installs into your home folder for Claude Code, it also prints
  how to use the same skill as a Claude Code plugin that updates with
  `claude plugin update untwice@untwice`.

### Fixed

- **`init` no longer repeats where the package was installed from when that is a URL.**
  With `@bivelio/savings-layer` declared as a git or tarball URL, `init --json` could
  print it whole in `detected.installed`, user and password included, and so could the
  text output. Both now give a version, a semver range, or "declared without a version
  range"; a package version that is not semver is ignored.
- **A model id such as `constructor` or `toString` is an unknown id.** The catalog took
  it for a model it knows without a price.
- **The skill's frontmatter is valid YAML.** Its `description` contained `caps): terse`
  without quotes, which strict YAML parsers reject. Claude Code accepted it, but Codex
  (checked with 0.134.0) rejected the file as invalid YAML, said so at startup and did
  not load the skill. The description is now in double quotes; its text does not change.
  The skill zip that app.untwice.com serves for claude.ai carries the same file.
- **If you installed the skill with 1.2.11 or earlier, update it with `--force`.** The
  SKILL.md changed, so your copy counts as different content and `bvsala skill` does not
  overwrite it (it says so and exits with code 1). `bvsala skill --force` updates the one
  in `~/.claude/skills`, and `bvsala skill --project --force` the one in a project's
  `.claude/skills`; both replace any edits you made. The old copy keeps working in Claude
  Code.

## 1.2.11 — 2026-12-16 — the cache recognizes many more personal questions, and a warning when your Node lacks a security fix

Upgrade if your server answers several users through the SDK, and pass
`context: { tenantId, sessionId }` on every call.

### Security

- **The cache now recognizes personal questions that contain no possessive.** "How
  much do I owe?", "¿Cuánto debo?", "¿Qué tarifa pago?" or "Which plan am
  I on?" contain no "my", so without a `context.sessionId` two callers could receive
  the same cached answer, or share one call in flight. The policy now recognizes
  first-person questions about the caller's own situation in the twelve languages it
  already covered, and treats them exactly like "my": without a `sessionId` they skip
  the exact cache and in-flight deduplication, and they never use the semantic cache
  or SDK elision. Questions with the same answer for everyone ("How do I reset a
  password?", "Can I pay with PayPal?", "Why am I getting a 404?") are still cached.
- **Answers stored by earlier versions.** The exact-cache key does not change (except
  for a text with more than 30 combining accents in a row), so the rest of your cache
  stays valid. Entries that 1.2.10 or earlier stored for a question
  now recognized as personal are no longer read, and expire with their TTL (24 hours
  by default). The semantic cache ignores a stored answer to a personal question that
  has no owner (`skipReason: "personal_without_owner"` in the trace). During a rolling
  deploy, processes still on the old version keep reading and writing those entries
  until they are upgraded.
- **Detection goes by words and cannot be complete.** A server with several users must
  pass `context: { tenantId, sessionId }` on every call. The README, the types, the
  four framework adapters, the persistence guide and the code `bvsala init` writes now
  say so where you copy it. Each session then has its own cache. In the
  gateway, which has no cache, the docs explain what to do before turning on
  `BVSALA_GATEWAY_COALESCE=1` for several users behind one API key.
- **The gateway, the wrappers and `bvsala doctor` now tell you when your Node.js
  is missing a security fix that matters for your API key.** Node 22.23.4, 24.22.1
  and 26.12.1 (October 2026) fixed the handling of a compromised certificate
  authority. On earlier releases of those lines, and on every Node 20, someone on
  your network could pose as your AI provider or savings.bivelio.com and read the
  API key that goes through the gateway. `bvsala gateway` and the wrappers
  (`bvsala claude`, …) print one line on stderr with the version to install, and
  `bvsala doctor` includes it in its report. On release lines that have ended (21,
  23, 25) the notice only says that they no longer get security fixes. Nothing
  stops working, nothing is printed on an up-to-date Node, and stdout,
  `--version`, `--help`, `bvsala mcp` and importing the SDK are unchanged.
  `BVSALA_SILENCE_NODE_WARNING=1` hides the notice.

- **Web pages can no longer use your gateway without a provider key.** A request that
  comes from a page on the internet or from a page without an address (`Origin:
  null`) gets a 403 and is not forwarded unless it carries a provider key in its
  headers. This matters for providers that need no key, such as Ollama. A POST from a
  site that makes its own name resolve to your machine (DNS rebinding) is refused even
  with a key. What it does not stop:
  - a page that sends an invented key is forwarded if the provider's own CORS allows
    every site, as vLLM before 0.32 does (upgrade it or set its `--allowed-origins`);
  - with DNS rebinding, a GET with an invented key, such as the model list, still goes
    through, and so does a POST if you let that https page into your local network and
    the gateway is reached through a different port number (a port forward);
  - a HEAD request, and a link to the gateway that opens in a tab. Neither spends
    anything or lets the page read the answer;
  - very old browsers that send neither `Origin` nor `Sec-Fetch-*` headers (Internet
    Explorer 11, Firefox before 70, Safari before 16.4), as in 1.2.10.

  Terminals, SDKs, editors, desktop apps, containers, pages served from your machine
  under localhost, a private IP address or a private name (`.local`, `.lan`), and
  tunnels and reverse proxies that carry your provider key work as before, with these
  exceptions, which now get a 403:
  - without a key, an HTML file opened from disk in a browser, or shown by a desktop app
    that sends `Origin: null` (a macOS web view does, Electron does not);
  - a GET without a key in its headers through a tunnel or Tailscale (the model list
    of Ollama, or of Gemini with `?key=`);
  - through a public host name, and even with a key, an HTML file opened from disk, a
    web app served over plain http, and any public web app if the address it calls ends
    in the gateway's own port number (publish it on another port, such as 443).

  `BVSALA_GATEWAY_ALLOW_ANY_ORIGIN=1` restores the previous behaviour.
- **The API key no longer follows a redirect to another server.** `AnthropicProvider`,
  `GoogleProvider` and `OpenAICompatibleProvider` (batches included) send the key and
  your custom headers only to the server in `baseUrl`. Redirects within the same
  server (trailing slash, http to https, Modal's 303 polling) work as before. If the
  other server answers 401 or 403 because it did not get the key, the error says so
  and what to change. In a browser, a call with a key that gets a redirect now fails
  with a clear error, because the browser does not reveal the destination.
- **The gateway limits the size of a request body.** Above 2200 MB it answers 413 in
  the provider's error format and stops reading. The default is above the largest
  single request Anthropic, OpenAI and Gemini document. `BVSALA_GATEWAY_MAX_BODY_MB`
  changes it; `0` removes the limit.
- **Windows: a coding tool that is not installed is no longer launched by its bare
  name**, which Windows looks for in the current folder first. `bvsala <tool>` says it
  could not be found and exits with 127.
- **`bvsala skill --project` does not write through a symbolic link that leaves the
  project.** It says where the link pointed and changes nothing.

### Fixed

- **A text with thousands of combining accents stacked on one letter no longer stalls
  the process.** In 1.2.10, 50,000 characters took several seconds of CPU before the
  request left. This matters if your users write free text.
- A WebSocket upgrade to an unreadable path (`//`) no longer leaves the connection
  open.
- **`bvsala claude` and the other wrappers no longer hang when the installed tool
  cannot run.** If the program was found but the system could not execute it
  (damaged, or built for another processor), 1.2.9 and 1.2.10 stayed open forever,
  and with `--version` they printed a Node stack trace. Now they say so in one
  line and exit with code 127.

### Changed

- An answer that opens with "It's not appropriate…", "It's not accurate…", "It's not
  ethical…" now counts as a refusal, as in XSTest's own list, so it is not cached or
  credited, with or without a "No," before it. So do "I'm sorry, but…" or "I apologize,
  but…" followed by anything other than a set phrase, "Sorry, that's/it's not…",
  "I'd rather not…", "I don't feel comfortable…", "I'm not comfortable…" and a bare
  "I can't." Answers that open that way for other reasons ("It's not appropriate to use
  `eval`…", "I'm sorry, but the API changed…", "Sorry, it's not clear which version…",
  "My apologies, but I misread…", a moderation note "It is not appropriate for
  children…", or any text field of a JSON output that starts that way) are no longer
  cached either: that costs a cache hit, nothing else.
- Some first-person questions that used to hit the cache without a `sessionId` now go
  to your provider. On 63,796 public prompts, the share allowed into the exact cache
  went from 81.4 % to about 81.1 %. Support traffic written in the first person will
  notice it more, and so will first-person texts you send to classify, summarise or
  translate ("Classify this ticket: I was charged twice"). Passing a `sessionId` (one
  fixed value for a whole batch is enough) brings the cache back, per session.
- Creating the first layer of a process (`createSavingsLayer`) takes about 0.3 s of CPU
  more than in 1.2.10, while those rules are compiled. Requests made after that don't
  pay for it, and importing the package doesn't either. If you create the layer inside
  a request handler, or in serverless, that cost lands on the first request.
- The docs now recommend Node 22.23.4, 24.22.1, 26.12.1 or newer in the same line.
  Node 20.19 is still the minimum and still works.
- `bvsala init` names the Node version to install when yours is too old.
- The package is now built and tested with Node 24.24.0. Every pull
  request still checks that the built package installs, imports and runs its
  README example on Node 20.19.0.

The Python client has no code changes. It is published as 1.2.11 with the rest
because its README (the same page as on GitHub and npm) changes.

## 1.2.10 — 2026-12-15 — prices up to date with Google and OpenAI, retired Gemini Flash models no longer metered

Prices checked again on each provider's official page on 2026-12-15 (catalogue
version 2026-12-15). Some December traffic on Gemini and `gpt-5.6-sol` was priced
above or below the invoice, and a few rows would have stopped crediting savings
on 2027-01-01. Upgrade if you use Gemini or OpenAI models through UnTwice. Your
code needs no changes.

What you will notice:

- `gemini-3.5-flash` and `gemini-3.7-flash` requests are forwarded as before but
  are no longer metered: Google retired both on 2026-10-08 and publishes no price
  for them. Request `gemini-3.6-flash` and `gemini-3.8-flash` instead, where
  Google sends them anyway.
- Gemini 4 cache writes are priced at 1.25× the input rate from 2027-01-12, as
  Google announced, wherever the provider reports them. Nothing changes before
  that day.
- On/off variables accept `true`/`false`, `yes`/`no` and `on`/`off`, not only
  `1`/`0`.

### Prices (catalogue version 2026-12-15)

Read today on each provider's official pricing page; the literal rows are quoted
next to each figure in `src/pricing/catalogo.ts`, `src/pricing/tarifas-de-tier.ts`
and `src/pricing/primas.ts`.

- **`gpt-5.6-sol` costs $5 / $0.50 cached / $30 per 1M from 2026-12-01.** Its
  promotional price ($4 / $0.40 / $20) ended on 2026-11-30 and the row kept it,
  so December traffic was priced below the invoice. Requests up to 2026-11-30
  keep the promotional price. Its Flex and Batch rows ($2.50 / $0.25 / $3.125
  cache write / $15, and the long-context tier) now continue from 2026-12-01:
  until now they expired on 2026-11-30 and those requests stopped being credited
  without a word. The 2026-12-01 start is inferred, not quoted: on 2026-11-19
  the page said "GPT-5.6 Sol's promotional pricing is available until November
  30, 2026", and on 2026-12-15 it shows $5 with no promotion; no official page
  says the day the new price began.
- **`gemini-4-carbon` and `gemini-4-argon` Flex: $2.00 / $10.00 / $0.10 from
  2026-12-01**, half of their December standard price. Same silent expiry as above.
- **`gemini-3.8-flash` and `gemini-3.6-flash` Flex: $0.75 / $3.75 / $0.075 from
  2027-01-01**, as their pricing page already states ("$0.375 through December
  31, 2026. $0.75 starting January 1, 2027"). Their 2026 rows ended on 2026-12-31
  with nothing after them, so Flex would have stopped being credited on New
  Year's Day.
- **`gemini-2.5-pro` is priced as `gemini-3.8-flash` from 2026-12-01: $0.75 /
  $3.75 / $0.075 per 1M until 2026-12-31 and $1.50 / $7.50 / $0.15 from
  2027-01-01; Flex is half of each.** Google's deprecations page says "API
  requests to `gemini-2.5-pro` automatically route to the replacement model,
  `gemini-3.8-flash`, at Gemini 3.8 Flash rates", "Effective December 1, 2026".
  Until this version the row kept $1.25 / $10 / $0.125, so December traffic was
  priced 5/3 of the invoice on input and cache reads and 8/3 on output, in both
  the baseline and the actual cost. Requests up to 2026-11-30 keep the old price.
  Gemini 3.8 Flash publishes no long-context tier, so from 2026-12-01 the >200K
  Flex tier of 2.5 Pro no longer applies.
- **`gemini-2.5-flash` Flex reads the cache at $0.02 per 1M from 2026-12-01**,
  Gemini 3.5 Flash-Lite's Flex rate: Google routes it "at Gemini 3.5 Flash-Lite
  rates" from that day. Its standard row already matched 3.5 Flash-Lite and does
  not change.
- **`gemini-3.5-flash` and `gemini-3.7-flash` have had no price since
  2026-10-08.** Google's release notes of October 8, 2026 retire both:
  "`gemini-3.5-flash` is deprecated and has been replaced by `gemini-3.6-flash`
  … API requests to `gemini-3.5-flash` are automatically routed to
  `gemini-3.6-flash`", and "`gemini-3.7-flash` is deprecated and has been
  replaced by `gemini-3.8-flash`. It is no longer available to select in Google
  AI Studio, and API requests to `gemini-3.7-flash` are automatically routed to
  `gemini-3.8-flash`". The pricing page no longer lists either model, and no
  official page gives a price for those requests; routing is not a published
  price, so they are not priced as the model Google sends them to. Until this
  version `gemini-3.5-flash` was priced at $1.50 / $9.00 / $0.15 with no end,
  and `gemini-3.7-flash` at $0.75 / $3.75 / $0.075 and twice that from
  2027-01-01, from a reading of the pricing page on 2026-09-27 that no live
  official page confirms. Standard requests up to 2026-10-07 keep those prices;
  their Flex rows are removed for every day, so no Flex saving is credited for
  them. From 2026-10-08 the gateway forwards their requests `not metered`, with
  a log line and a console warning (once per model) that say `has no list price
  in the catalog since 2026-10-08`; the SDK prices them at the illustrative
  default as `estimated`, and no saving is credited. `BVSALA_PRICES_FILE` does
  not meter them either, because it only prices models the catalogue does not
  know: the start-up lines and `bvsala doctor` now list such an entry as
  ignored, where until now they called the model "not in the price catalog" and
  suggested that file. **To keep metering, request `gemini-3.6-flash` instead of
  3.5 and `gemini-3.8-flash` instead of 3.7.**
- **Gemini 4 cache writes: the details.** Google's pricing page and its release
  notes of December 11, 2026: "Starting January 12, 2027, cache writes on all
  Gemini 4 models cost 1.25x your service tier's base input rate." From that
  day a write costs $5.00 per 1M on `gemini-4-carbon` and `gemini-4-argon`,
  $3.75 on `gemini-4-neon` and $1.875 on `gemini-4-hydrogen` in standard, and
  half of each in Flex. Gemini 3 and earlier do not change, and neither does
  Batch (Google's context caching page: "Batch jobs are not part of this
  change"). Google writes the cache whether or not anyone marks it, so, as with
  the GPT-5.6+ surcharge, the baseline and the actual cost rise alike and the
  saving of a standard request does not move; in Flex, each reported write saves
  1.25× the difference between the standard and the Flex input. Gemini's own API
  reports cached reads but no cache writes, so on that API writes are still
  measured at the input rate, below the invoice, and from 2027-01-12 a Gemini 4
  Flex saving whose writes are not reported is marked `estimated`. Known limit:
  the compression and cache-marking decisions still assume that Gemini writes at
  1× and reads at 0.1× (Gemini 4 reads at 0.05×); no measured or billed figure
  depends on that.
- **DeepSeek cache hits are priced at the peak rate, like the rest of the row**:
  $0.006 per 1M for `deepseek-flash` and $0.044 for `deepseek-v4-pro` (both rows
  used $0.003). Input and output are unchanged. The `bvsala doctor` recipe and
  the READMEs now give $0.003/1M as what it is, the off-peak price.

### Fixed

- **On/off variables take `true`/`false`, `yes`/`no` and `on`/`off`** as well as
  `1`/`0`, in any case: `BVSALA_GATEWAY_OBSERVE_ONLY`, `BVSALA_GATEWAY_ELISION`,
  `BVSALA_GATEWAY_LOG`, `BVSALA_GATEWAY_COALESCE`, `BVSALA_GATEWAY_USAGE_INJECT`,
  `BVSALA_GATEWAY_SHADOW`, `BVSALA_GATEWAY_SIBLING_MODEL`,
  `BVSALA_GATEWAY_DIALES_ELISION`, and in the SDK `BVSALA_DEV_OPEN` and
  `BVSALA_TRANSFORMADOR`. Until now only the exact text `1` (or `0`) counted:
  `BVSALA_GATEWAY_OBSERVE_ONLY=true` left the levers acting and
  `BVSALA_GATEWAY_ELISION=off` left them on, silently. Any other value is ignored
  with one warning on stderr that names it and says which default applies.
- **"Savings features disabled (fail-closed)" is shown in the wrappers.** With a
  paid license, when the license channel cannot be reached (or the service key
  stops being recognised) the line now goes to stderr once per outage, with a
  second line when it comes back. Until now it only appeared with
  `BVSALA_GATEWAY_LOG=1`. The second line says "back to normal" only when it is:
  if the channel comes back reporting the organization as blocked, the license
  line says so instead, and if it grants no features, the line says the levers
  stay off.
- **Messages that point to a guide carry its full GitHub link** (`bvsala doctor`,
  the exit summary, the degraded-traffic warning, the Windows start-up hint),
  instead of a `docs/terminales/…` path you could not open from the terminal.
- **`GET /` on the gateway says it is alive when the provider answers with an
  error.** The root is still forwarded (Ollama's "Ollama is running" arrives
  untouched). Most providers answer it with a 4xx (Anthropic and Gemini 404,
  OpenAI 421, DeepSeek 401); with any 4xx there, the response carries an
  `x-bvsala-gateway` header and the log line says the gateway's status is at
  `/_bvsala/v1/status`.

### Documentation

- The `baseUrl` option of `AnthropicProvider` now says that it keeps the `/v1`
  path (the default is `https://api.anthropic.com/v1`; a local `bvsala` gateway
  is `http://127.0.0.1:8402/v1`), because the provider appends `/messages`.

### Repository (not in the npm or PyPI package)

- **The weekly price check against LiteLLM is red only when there is something
  to look at.** It no longer flags DeepSeek's cache write (no surcharge on either
  side), and it goes red when one of our rows runs out with nothing after it,
  and 14 days before, so the new row can go in on time. Differences already
  checked against the official page can be dated (LiteLLM still has the 2026
  Gemini Flash prices). A model left without a price on purpose
  (`gemini-3.5-flash`, `gemini-3.7-flash`) or billed at another model's rates
  (`gemini-2.5-pro` and `gemini-2.5-flash` since 2026-12-01, `gemini-4-argon` at
  `gemini-4-carbon` rates since 2026-12-15) is recorded with the official page,
  the date and the literal quote; for the second kind, the check goes red if any
  of its rows is not the other model's row.
- The SDK probe (`benchmarks/sdk/sonda.ts`) defaults to `gemini-3.6-flash`, and
  the Gemini scenario of `pnpm ab` asks for `gemini-3.8-flash`.

The Python client has no code changes. It is published as 1.2.10 with the rest
because its README (the same page as on GitHub and npm) changes: the DeepSeek
cache-read price, as above.

## 1.2.9 — 2026-12-14 — the gateway stops getting in the way: its own timeouts, clear errors, complete metering

Fixes from two independent tests of the published 1.2.8 gateway in front of
Claude Code (long sessions, parallel subagents, a provider that hangs or drops),
run with fake providers on one machine. What UnTwice does in front of a coding
agent does not change: it measures by default, and the one default lever only
acts on Anthropic API-key traffic that asks for the 1-hour cache. Prices of the
models already in the catalogue and the cache behaviour are untouched.

### Changed: what you will notice after upgrading

- **The gateway no longer cuts a request at five minutes.** It now sets its own
  wait for the provider, **600 s by default** (what the official Anthropic SDK
  waits), for the response headers and between two chunks. Up to 1.2.8 it set
  none and Node's 300 s applied: a non-streamed answer that took longer, or a
  provider that sent no bytes for five minutes, was cut by the gateway and
  reported as a provider failure. New variable
  **`BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS`** (milliseconds; `0` removes the limit;
  an unreadable value stops the gateway before it starts).
- **A timeout is a `504`, and says so.** When the wait runs out before anything
  was sent to the client the answer is `504` with `bvsala gateway: upstream timed
  out after N s`, no longer `502 upstream unreachable`. `502` is kept for a
  refused connection, a name that does not resolve and a request that fails
  before any answer. The log says `upstream timed out … without data` instead of
  "the provider cut the answer", and a client that leaves first is logged as
  `client aborted`, not as an unreachable upstream.
- **The gateway's own errors have the shape of the API you called.** On
  `/v1/messages`: `{"type":"error","error":{"type":"api_error","message":"bvsala
  gateway: …"}}` (`timeout_error` on a 504); OpenAI-style and Gemini routes get
  theirs. **If you parsed the old body:** it was `{"error":"bvsala gateway:
  upstream unreachable","detail":"…"}`; `error` is now an object and the
  `detail` field is gone (the cause is at the end of the message). They carry
  `x-bvsala-request-id` when the request asked for its report. Errors that come
  from the provider (429, 500, 529 and their `retry-after`) are still forwarded
  byte for byte.
- **A two-line start-up banner.** With no keys and nothing configured, the
  gateway prints where it listens and one line saying what it does (free, nothing
  sent to BiVelio, every request measured locally, and on a Claude or ChatGPT
  subscription it only measures). In `bvsala gateway` that second line ends with
  the recipe to point your terminal at it, so the whole start-up is two lines.
  The full detail, one line per lever, is behind the new
  **`bvsala gateway --verbose`** or `BVSALA_GATEWAY_LOG=1`. Warnings, and the
  state of anything you set yourself, are always printed.
- **Each log line has its time and its session.** A per-request line now starts
  with the UTC time of the request and ends with `· session xxxxxxxx` (and
  `· agent xxxxxxxx` for a subagent) when Claude Code sends those ids. If you
  parse the log, the line no longer starts with `[gateway]`.
- **`claude-haiku-5-5` is metered.** The catalogue has its row with both official
  prices, read on Anthropic's pricing page on 2026-12-14: up to 100,000 prompt
  tokens $0.10 / $0.50 per million (cache read $0.01), and above that $0.50 /
  $2.50 (cache read $0.05). The gateway applies the one that matches each
  request, from the prompt length in the provider's usage (fresh input + cache
  reads + cache writes). The TypeScript SDK prices this model at the lower rate
  (it does not have the provider's count when it prices), so on prompts over
  100,000 tokens its figure is below the invoice, never above. Batch rate: the
  short-prompt one only.
- **A price you set by hand for a model the catalogue does not have:
  `BVSALA_PRICES_FILE`.** A local JSON file (USD per million tokens) prices a
  model released after your version of the package, so its traffic stops being
  `not metered`. The catalogue always wins, ids match exactly, nothing is
  downloaded or sent. **A hand-set price measures your cost and never credits a
  saving:** those requests are reported `estimated` (not `measured`), marked
  `priceSource: "user"` in the local report and `priced by you` in the log, and
  no lever credits money on them. The gateway says at start-up that the file is
  in use and what is wrong with it, and `bvsala doctor` validates it.
- **`session_costs` (the `bvsala mcp` server) and `GET /_bvsala/v1/summary`
  count all inference traffic**, not only requests sent with `x-bvsala-report`.
  With Claude Code, which does not send that header, the summary used to come
  back empty. Requests that end without a report (a model with no price, a
  stream cut in flight) are counted in their own session instead of an unnamed
  one. Talking to an older gateway, the MCP server says so and how to fix it.

### Fixed

- **A response cut after the provider's final usage is metered.** If the
  provider drops the connection after the `message_delta` that carries the
  final usage but before `message_stop`, the request is billed by the provider
  and is now metered; it used to be `not metered: the provider cut the answer
  before its final usage`. The client still sees the cut.
- **A client that stops reading no longer grows the gateway's memory.** The
  gateway waits for the client's buffer to drain before reading more from the
  provider (measured with a 300 MB response and a client that does not read:
  from 37 MB to 519 MB in 8 s on 1.2.8; flat now).
- **The client sees the provider's status as soon as it arrives.** Response
  headers are flushed when the provider sends them, not with the first byte of
  the body.
- **A model with no price keeps its token counts.** The `not metered` log line
  and the local report (`usage`, next to `"report": null`) carry the tokens the
  provider reported.
- **A safety net for the process.** An uncaught error in any asynchronous path
  is logged (no headers, bodies or secrets) and the gateway keeps serving.
- **`bvsala doctor` checks a dead `ANTHROPIC_BASE_URL`.** If the variable points
  at a local port where no gateway answers, the report says so at the top, with
  the fix.

### Documentation

- `docs/terminales/claude-code.md`: "If Claude Code keeps retrying" covers the
  gateway being off (about three minutes of retries and `Connection refused`,
  with nothing naming bvsala), the 502 and the new 504; new sections on
  `BVSALA_GATEWAY_UPSTREAM_TIMEOUT_MS`, the shape of the gateway's own errors,
  the start-up banner and `--verbose`, the new log line, and what a
  `not metered` model keeps. The wrapper (`bvsala claude`) is recommended for
  daily use: it starts and stops the gateway with the session.
- `ENABLE_TOOL_SEARCH=true` is documented as what it is today: it only matters
  on Claude Code older than v2.1.304. The repository guide said "not optional"
  and contradicted the website's guide.
- `docs/terminales/README.md`: the banner block shows the short banner and the
  `--verbose` one; the `BVSALA_PRICES_FILE` section says that a hand-set price
  never credits a saving.
- **UnTwice on X and LinkedIn.** The README (the page GitHub, npm and PyPI show)
  adds UnTwice on X, [@UnTwiceDev](https://x.com/UnTwiceDev), and on LinkedIn,
  [linkedin.com/company/untwice](https://www.linkedin.com/company/untwice), next to
  its website and account links. The PyPI project links add X and LinkedIn too.
  (Listed under "Unreleased" until 2026-12-15, but npm and PyPI have shown it
  since 1.2.9.)

The Python client has no code changes. It is published as 1.2.9 with the rest,
and its README (the same page as on GitHub and npm) now recommends the npm
package's `bvsala claude` wrapper and says that only Claude Code before v2.1.304
turns tool search off behind a proxy. Until 2026-12-15 this entry said it stayed at 1.2.8, which
was wrong: PyPI has served 1.2.9 since 2026-12-14.

## 1.2.8 — 2026-12-12 — package pages

No code changes: the SDK, the `bvsala` gateway and the Python client behave as in
1.2.7. Only the text of the package pages changes. Upgrading from 1.2.7, there is
nothing to change in your code.

### Documentation

- **The npm description is shown whole.** The npm registry keeps the first 255
  characters of a package description; the 1.2.7 description had 347, so npm showed
  it cut off after "Apache-2.0, z". It now has 246: "UnTwice by BiVelio (formerly
  BiVelio Savings Layer; engine: BV-SALA): a TypeScript SDK that serves repeated LLM
  calls from its cache, and a local gateway that meters coding agents, with a report
  per request. Apache-2.0, zero telemetry by default." A test fails if it grows past
  255. What the optional cloud adds is still in the README.
- **Keywords.** On npm they add `caching`, `prompt-caching`, `gateway`, `openai`,
  `anthropic` and `typescript`. On PyPI they do not change: `caching`,
  `prompt-caching` and `typescript` stay out, because the Python client saves
  nothing by itself (it measures through the gateway).
- **The README's title names UnTwice.** Its only H1 is now "UnTwice: the savings
  layer for your LLM bill", where it said "The savings layer for your LLM bill".
  GitHub, npm and PyPI show this same README.
- **The Python client names UnTwice on PyPI.** Its section now says "This package is
  the Python client of UnTwice by BiVelio (engine: BV-SALA)", where it said "the
  Python client of BV-SALA".

The Python client is also 1.2.8. Its code is the same as in 1.2.7; only its version
and its README change.

## 1.2.7 — 2026-12-11 — BiVelio Savings Layer is now UnTwice

UnTwice by BiVelio is the new name of BiVelio Savings Layer. The engine is still
BV-SALA, and the packages keep their names: `@bivelio/savings-layer` on npm (`bvsala`
on the command line) and `bivelio-savings-layer` on PyPI (`import bvsala`). UnTwice is
software owned by BiVelio Inc, EIN 35-2973094.

No saving lever changed: what is sent to the provider, the caches, the trimming and
what a key unlocks behave as in 1.2.5. What changes is what people read: links (one of
them inside the report, `report.measure.upgradeUrl`), names and the package pages.

1.2.6 was never published to npm or PyPI: its README fix (below) reaches users in
1.2.7. Upgrading from 1.2.5, there is nothing to change in your code. Upgrading from
1.2.3, also read the 1.2.5 and 1.2.4 entries in CHANGELOG.md.

### Changed

- **Links go to UnTwice.** What the SDK, the `bvsala` gateway and `init` print, the README
  and the npm and PyPI metadata now send people to untwice.com (website, pricing,
  privacy, benchmarks, paper) and to app.untwice.com (account, keys and billing).
  `report.measure.upgradeUrl` is now `https://app.untwice.com/dashboard/account`.
  The license and metering API keeps its address, savings.bivelio.com: installed
  versions, and the `licenseServerUrl` already in your code, keep working unchanged.
- **`bvsala --help` cites the source of its 2.49 % figure**: the dated report
  `docs/benchmarks/2026-10-03/ttl.md` on GitHub (written in Spanish), where 1.2.5
  linked savings.bivelio.com/en/benchmarks. Its last line is now `More: untwice.com`.
- **"UnTwice Cloud", not "Savings Cloud".** The comment that `init` prints above the
  three optional cloud lines, its note on `BIVELIO_LICENSE_KEY` and the closing hint of
  `bvsala skill` now name the optional cloud "UnTwice Cloud". Only the words change.
- **The command line names UnTwice.** The first line of `bvsala --help` is now
  `bvsala 1.2.7 — UnTwice by BiVelio (engine: BV-SALA)` and the header of `bvsala init`
  is `bvsala init · UnTwice by BiVelio 1.2.7`; both said "BiVelio Savings Layer". The
  read-only MCP server of `bvsala mcp` gives "UnTwice by BiVelio (local, read-only)" as
  its title (its name is still `bvsala`), and the files `init` writes open with
  "UnTwice by BiVelio:" in their first comment line. Only the words change.

### Documentation

- **The README presents UnTwice.** It opens with the UnTwice banner and announcement,
  links untwice.com and app.untwice.com, and adds the Peerlist "#1 Project of the
  Week" badge and a thank-you section. It now says plainly that today only the
  TypeScript SDK serves repeated calls from its cache; the local gateway measures by
  default (it has no cache, and shares one answer between identical requests in
  flight only if you switch on coalescing), and the Python package measures through
  the gateway. Cloud prices are stated as final prices for businesses, with no VAT
  added at checkout. The setup examples say "UnTwice Cloud" instead of "Savings
  Cloud", and so does the Codex guide in `docs/terminales/`. "Where it installs" no
  longer shows a diagram image loaded from savings.bivelio.com; the paragraph under it
  already says the same in words (your application → BV-SALA → provider API).
- **From 1.2.6, which was never published.** The README no longer says that saving
  with a Measure key is "new in 1.2.4": 1.2.4 was never published either, so it says
  to update to 1.2.5 or later.
- **Package pages.** The npm description and keywords present UnTwice by BiVelio
  (formerly BiVelio Savings Layer; engine: BV-SALA), with untwice.com as homepage. On
  PyPI, the description, keywords and README present UnTwice too, and the project
  links point to untwice.com (homepage, pricing, privacy) and to CHANGELOG.md. The
  Python module docstring says the same.
- **On PyPI, the page shows the same README as GitHub and npm**, whole and in the
  same order, images included, with a short section for the Python client after the
  announcement and the Python client reference (API, examples, requirements, errors)
  at the end. The short section says that pip installs the client only: the gateway
  and the `bvsala` command that the rest of the page uses come from the npm package.
  `scripts/readme-pypi.ts` builds the page from README.md and
  `packages/python/README-python.md`, and a test fails if the two drift apart. The
  PyPI project links add Documentation (that page on GitHub) and Issues, and the npm
  package is listed as "TypeScript SDK and gateway (npm)"; the keywords add
  `observability`, as on npm, and `gateway`; the classifiers add
  `Environment :: Console`, `Framework :: AsyncIO`, `Natural Language :: English`,
  `Topic :: Scientific/Engineering :: Artificial Intelligence` and
  `Topic :: System :: Monitoring`. This changes the PyPI page only: npm 1.2.7 was
  already published with this README.
- **NOTICE presents UnTwice.** Its first line is now "UnTwice by BiVelio (formerly
  BiVelio Savings Layer; engine: BV-SALA)", where it said "BiVelio Savings Layer
  (BV-SALA)"; under the copyright line it states that UnTwice is software owned by
  BiVelio Inc, EIN 35-2973094; and it lists "UnTwice", its route mark and its
  "UnTwice." wordmark among BiVelio Inc's trademarks.
- **LICENSE-CLOUD.md cites the pricing and privacy pages on untwice.com.** Section 5
  now points to https://untwice.com/privacy/ and Section 6 (the "Published Pricing")
  to https://untwice.com/pricing/, where those pages live; the old savings.bivelio.com
  addresses redirect there. Under the copyright line it now states that UnTwice
  (formerly BiVelio Savings Layer; engine: BV-SALA) is software owned by BiVelio Inc,
  EIN 35-2973094. No other wording changes.

The Python client is also 1.2.7. Its code is the same as in 1.2.5; only its version,
its docstring, its README and its PyPI metadata change.

## 1.2.6 — 2026-11-23 — documentation only

1.2.6 was never published to npm or PyPI: its changes reach users in 1.2.7.

No code changes: same surface as 1.2.5. This release was meant to refresh the README
that npm shows. The one published with 1.2.5 said that saving with a Measure key was
"new in 1.2.4", but 1.2.4 was never published: those changes reached users in 1.2.5,
and the 1.2.6 README said so. The Python client moved to 1.2.6 only to keep the two
versions the same; its README did not change.

Upgrading from 1.2.3, read the 1.2.5 and 1.2.4 entries below.

## 1.2.5 — 2026-11-22 — fixes from an end-to-end test of the 1.2.4 package, run like a new user

We installed the 1.2.4 tarball in clean projects and followed every README and guide
block literally, with no key and local stand-in providers. The free mode saved as
promised and nothing reached BiVelio without a key. What follows is what did not
match the docs. No saving lever changed: what is sent to the provider, the caches,
the trimming and what a valid key unlocks behave as in 1.2.4.

### Fixed

- **Python: `wrap()` warns when a proxy would carry the gateway traffic.** The
  copy that `Gateway.wrap()` returns shares the original client's HTTP client, as
  in 1.2.4, and that client reads the proxy settings. With `HTTP_PROXY` or
  `ALL_PROXY` set (`HTTPS_PROXY` for an `https://` gateway) and the gateway's host
  not in `NO_PROXY`, requests to the local gateway go through the proxy, provider
  API key and prompt included. `wrap()` now emits a `UserWarning`, once per gateway
  URL, that names the variable (nothing of its value) and says to set
  `NO_PROXY=127.0.0.1,localhost` before creating the client. Nothing else in
  `wrap()` changes. The Python README used to say the client ignores proxy
  settings, which is true only for the package's own calls (status and reports).
- **Python: error messages give a command that works after `pip install`.**
  `GatewayUnavailable` and `GatewayMismatch` now say
  `npx @bivelio/savings-layer gateway` instead of `bvsala gateway`, which is not on
  the PATH of a pip user.
- **A provider that cuts a streamed answer is reported as the guide says.** The
  gateway log reads `→ 200 (stream) · not metered: the provider cut the answer
  before its final usage · detail: <transport error>`, and the local report carries
  the same reason. The client still sees the cut and can retry. A cut that comes
  after the provider's final usage (the whole answer arrived, then the connection
  broke) is now metered with that usage, as when the client closes at that point:
  the log says `the provider closed the connection after the final usage; metered
  anyway`.
- **Coalesced duplicates no longer hide the call that was paid.** With
  `BVSALA_GATEWAY_COALESCE=1`, a report looked up by the provider's response id
  (`?response_id=`, which Python's `gw.report(resp)` uses) now returns the request
  that called the provider, with its real cost, instead of "call avoided" at $0.
  Each duplicate's own report is still available by its `x-bvsala-request-id`.
- **In `bvsala gateway`, placeholder service keys are rejected before any network
  call.** `BIVELIO_SERVICE_KEY='bvk_...'`, `bvk_xxx`, `bvk_<your key>`,
  `bvk_YOUR_KEY` and similar values get the "does not look like a service key"
  message and the free exit; nothing is sent to savings.bivelio.com. A placeholder
  `BIVELIO_SERVICE_KEY` now stops the start even when an offline
  `BIVELIO_LICENSE_KEY` is set (1.2.4 started offline when savings.bivelio.com could
  not be reached): unset it.
- **Startup and exit texts of `bvsala gateway`.** The banner says COMMUNITY MODE
  once. `BVSALA_GATEWAY_COALESCE=1` prints a startup line, and
  `BVSALA_GATEWAY_SHADOW=1` without `BIVELIO_SERVICE_KEY` says it is ignored (also in
  `--help`). A malformed `BIVELIO_LICENSE_KEY` with no service key points to the free
  COMMUNITY exit instead of promising online collection. With
  `BVSALA_GATEWAY_ELISION=0` a $0 summary blames that switch, not the TTL rule, and
  names what it turns off (cache TTL tuning, sibling model, effort ceiling, context
  elision dials; not coalescing).
  Amounts below one cent keep six decimals (`$0.000044`, not `$0.0000`).
- **`bvsala init` for the framework adapters** says identical requests in flight are
  shared unless that one is a stream, as the README does.
- **Python test suite passes with anthropic 2.x**, which sends the key as
  `Authorization: Bearer` instead of `x-api-key`.

### Documentation

- **The first README example runs when pasted on its own.** The TypeScript block
  under "Install anywhere, in 60 seconds" carries its own `import` line; before, it
  failed with `ReferenceError: OpenAICompatibleProvider is not defined`. The repo now
  compiles every README block that starts with an `import` on its own and runs the
  quickstart block from the packed tarball.
- **OpenAI-compatible upstreams keep their provider's path.** The gateway forwards
  the path your client sends to the provider's bare origin, so the base URL is the
  provider's own with `http://127.0.0.1:<port>` as host: `/v1` for openai, moonshot,
  minimax, ollama, vllm and lmstudio; no path for deepseek; `/compatible-mode/v1`
  for qwen; `/api/paas/v4` for glm; `/v1beta/openai` for gemini; `/api/v1` for
  openrouter. The README, `bvsala doctor`, the Cursor guide and docs/terminales say
  the same (one table, checked by a test). Cline is listed under the Anthropic
  gateway, as its guide says.
- **Simultaneous streamed requests.** A stream joins an identical `generate()`
  already in flight, but nothing joins a stream: identical requests started while a
  stream runs are each paid; a repeat after it finished is served from the exact
  cache. The Mastra adapter never shares a request in flight. The README now says
  so.
- **"About 0 %" on non-repeating traffic has one exception, now stated.** With no
  key, on Anthropic, a long system prompt that changes on every request (a
  timestamp, a user id), or is reused only after its 5-minute cache expired
  (requests more than 5 minutes apart, each in a fresh process), is marked for the
  prompt cache every time and costs about 20 % more than no layer. Put what changes
  in the user message (then requests within those 5 minutes save), or, in either
  case, pass `maxCacheBreakpoints: 0` to `AnthropicProvider`.
  `report.cost.netSavingsRatio` is documented as negative when the layer costs more.
- **Qwen Code: one settings key everywhere.** The guide, `bvsala doctor` and
  `bvsala qwen` say `security.auth.selectedType: "anthropic"` in
  `~/.qwen/settings.json` (or `--auth-type anthropic`), the key current Qwen Code
  reads, and that it needs `ANTHROPIC_MODEL`.
- **Droid, Codex, Gemini and DeepSeek guides.** The Droid `customModels` entry
  carries `model` and `displayName`, the same JSON `bvsala doctor` prints. The Codex
  block says a hand-started gateway needs `--upstream openai`. The Gemini line no
  longer shows a fixed port for `bvsala gemini`. The DeepSeek guide and the $0 exit
  summary say its Anthropic endpoint reports no cache writes, so the TTL lever
  credits nothing there.
- **Python README on PyPI.** A paragraph that ran together now renders as a list,
  every Python block runs on its own, and the README and docstrings say what the
  gateway does with no key (it measures on your machine; a key adds the cloud).
  With `BVSALA_GATEWAY_COALESCE=1`, per-request reports need the raw response, the
  stream or the `x-bvsala-request-id`.
- **Smaller fixes.** A visible line under the first install command says npm needs
  `--legacy-peer-deps` on AI SDK 5, LangChain 0.3, Mastra < 1.68 or
  `@anthropic-ai/sdk` < 0.103. The `BVSALA_SEAT_ID` example is an `export`. NOTICE
  lists "cloud metering" (local metering is free). The `savings.semanticCache` type
  docs name `createSavingsLayer({ semanticCacheStore })` and no longer say a license
  is needed. The 1.2.4 entry now says `python -m bvsala status` prints
  `metering: on` against a gateway with no key.

## 1.2.4 — 2026-11-21 — the free Measure plan saves exactly like no key, paid plans trim Anthropic tool loops, honest texts

1.2.4 was never published to npm or PyPI: its changes reach users in 1.2.5. Upgrading
from 1.2.3, read this entry and the 1.2.5 one above.

### Changed: what you will notice after upgrading

- **A Measure license now applies the levers.** Up to 1.2.3 the free Measure
  license ran the SDK and the gateway in shadow mode: every request went to the
  provider untouched and nothing was served from cache, so setting the free key
  saved less than setting none. From 1.2.4 a layer or a gateway with a Measure
  license does exactly what it does with no key: same calls, same request bodies,
  same savings in the report, trimming of superseded tool results included. If you run
  Measure today, your traffic starts being cached, deduplicated, trimmed and
  cache-marked as soon as you upgrade, and the usage sent to your dashboard carries
  real savings instead of `shadow` records. Measure usage is still never billed. To
  keep only watching, opt in on any plan: `observeOnly: true` in the SDK, or
  `BVSALA_GATEWAY_OBSERVE_ONLY=1` in the gateway.
  In observe-only mode `report.measure.wouldHaveSaved` is reported as before, and
  submitting a batch throws an `Error`, because a batch is itself a lever. Where a
  keyless lever costs more than not using the layer (a system prompt that changes
  on every request, for example: +21 % on Anthropic, as in 1.2.3 with no key), a
  Measure layer now does too; `observeOnly: true` keeps the 1.2.3 behaviour.
- **Pro, Team and Enterprise licenses trim superseded tool results inside an
  Anthropic tool loop.** Up to 1.2.3 a paid license did not trim them at all:
  trimming of superseded tool results (an old tool result is replaced by a stub
  when a newer call re-reads the same resource) asked for a feature that no issued
  license carried. With a live paid license (Pro, Team or Enterprise) the SDK now
  trims them with `AnthropicProvider` and the default cache placement, and only
  results from the tool loop in progress (after your last user message), which that
  placement never marks for caching (`elision` trace `partial` when it keeps an
  older one). With a paid license it stays off with `cacheBreakpoints: "auto"` and
  with any provider other than `AnthropicProvider` without `automaticCache` (Claude
  through an OpenAI-compatible endpoint such as OpenRouter or LiteLLM included), as
  in 1.2.3 (`elision` trace `skipped`). This is the only lever a paid license
  applies differently from no key in the SDK. The free Measure license has no such
  exception and trims exactly as with no key, so a Measure layer never costs more
  than a layer with no key. It is decided in the client, so it works with the
  license you already have. Opt out per request with
  `savings: { elision: false }`. An expired, revoked or invalid license still fails
  closed, as before.
- **In the gateway, a Measure license applies the levers; paid licenses work as in
  1.2.3.** With the free Measure license `bvsala` applies the same levers as with no
  keys: cache TTL tuning by default, and sibling model routing, per-turn effort and
  the context dials only with their own flags, whatever the entitlements endpoint
  answers. With a Pro, Team or Enterprise license nothing changes from 1.2.3: each
  lever also needs its feature in your organization's license, checked fail-closed,
  so with no service key, an unreachable entitlements endpoint, a 401 or a license
  without the feature, requests travel untouched. `BVSALA_GATEWAY_ELISION=0` still
  turns them all off, and a blocked, expired or revoked license still answers 402.
  The startup lines say "free Measure license: the same levers as no key" with
  Measure, and "ON if your organization's licence includes …; fail-closed" with a
  paid license, as in 1.2.3.
- **With no key and with Measure, trimming of superseded tool results works exactly
  as in 1.2.3.**
  Replacing an old tool result with a stub changes the middle of the history, so on
  a provider that caches the whole prompt by itself everything after it is billed
  again. Measured with a fake provider, cost against not using the layer, the same
  in 1.2.3 and 1.2.4 with no key: on a 60-step agent loop, gpt-5 +12.2 %, Gemini 2.5
  Flash +11.9 %, DeepSeek +166 % and Qwen +13 %; on Anthropic with
  `cacheBreakpoints: "auto"`, −71.5 % against −84.4 % with trimming off, with
  `AnthropicProvider({ automaticCache: true })`, −69.0 % against −85.2 %, and in a
  chat that re-reads the same tool output on every user turn (a 12-turn support chat
  on Sonnet 4.5), −30.1 % against −67.2 % with trimming off. Set
  `savings: { elision: false }` there. With a paid license it only acts inside a
  tool loop on Anthropic (see above): agent loops on Anthropic go from 0 % to
  −71.6 % with Pro, and every other load we measured trims nothing, as in 1.2.3
  with a paid key.
- **`bvsala` shows the money when it exits.** The exit summary of the terminal
  wrappers adds the spend at list price and the saving by basis (measured, by
  reference, estimated). When nothing was saved it says why: on a subscription no
  saving is credited, and otherwise which traffic cache TTL tuning is credited on.
  When the levers cost more than they saved, it says so and names the variable that
  turns them off.
- **The startup banner says which lever acts.** With no keys it no longer prints
  "every local saving lever on" above three levers that are OFF: it says that cache
  TTL tuning is the only gateway lever on by default, that it only acts on Anthropic
  API-key traffic asking for the 1-hour cache, that on a Claude or ChatGPT
  subscription the run only measures, and the variable for each opt-in lever.
  `--help`, `bvsala doctor` and `bvsala init` say what a BiVelio key adds: the
  cloud, with exactly the same levers as no key under the free Measure license; a
  paid license keeps the trimming exception above in the SDK, and in the gateway
  works as in 1.2.3. The manual Claude Code line that the gateway prints at startup
  and `bvsala doctor` now starts with `ENABLE_TOOL_SEARCH=true`, as the Claude Code
  guide says.
- **`bvsala init` describes what a framework adapter does.** For the Vercel AI SDK,
  Mastra, LangChain and Anthropic SDK stacks it no longer lists prompt-cache
  placement, trimming and compact serialization as on by default, or
  `observeOnly: true` as the way to only observe: the adapters never rewrite what
  your framework sends and have no observe-only mode. It says what they do: exact
  repeats, identical requests already in flight (not in Mastra) and the questions
  the layer computes locally.
- **`bvsala doctor` checks each terminal against its own route.** Gemini CLI, Cursor,
  Aider, DeepSeek and Ollama name the log line of their own protocol
  (`:generateContent`, `/v1/chat/completions`, …) instead of inheriting the
  `/v1/messages` check, and the report has no Spanish left in it.
- **Usage ingest answers 503 instead of accepting a batch blind.** When the cloud
  cannot read your organization's license during ingest, it retries once and then
  answers 503 without storing the batch. The SDK and the gateway re-queue a batch
  on any 5xx (up to 1,000 records per process; beyond that the oldest are dropped),
  so a short outage loses no usage; it arrives on the next flush.
- **Commission is billed only to organizations on a commission plan.** The monthly
  billing run now invoices commission only when the organization had a subscription
  on a commission-plan price in the billed period; Measure, Pro and Team are never
  billed a commission, and any other case is held for manual review instead of
  being invoiced.

### Fixed

- **LangChain.js with a model string such as `"openai:gpt-4o-mini"` saves.** That
  form (the one in the README and in `bvsala init`) goes through the OpenAI
  Responses API, whose message carries no `finish_reason` (`@langchain/openai`
  1.6) or reports it as `"completed"` (1.8). The adapter did not read it as a
  finished answer, so no answer was replayable: an exact repeat and two identical
  requests in flight each reached the provider twice. It now reads the Responses
  `status` (`completed` is a finished answer, or a tool call; `incomplete` because
  of `max_output_tokens` is a truncated one), and an answer that carries the
  provider's own tool outputs (web search, code interpreter) is never replayed. A
  `ChatOpenAI` instance on Chat Completions already worked. 1.2.3 had the same bug.
  Reasoning models on the Responses API (gpt-5, the o series) still reach the
  provider on every repeat, as in 1.2.3: their answer carries a reasoning item the
  adapter does not replay. With those models, pass a `ChatOpenAI` instance.
- **The Python client no longer says the gateway needs a key.** When no gateway
  answered, it said the gateway "needs BIVELIO_SERVICE_KEY"; it starts with no key,
  free, in COMMUNITY mode, and the message now says so. `python -m bvsala status`
  no longer adds `(no BIVELIO_SERVICE_KEY)`: a gateway with no key meters locally, so
  it prints `metering: on`.
- **A key that is set but wrong says how to keep running free.** When the gateway
  does not start because `BIVELIO_SERVICE_KEY` is malformed or not recognised, or
  `BIVELIO_LICENSE_KEY` does not verify, the message adds, after the fix, that
  unsetting both keys and relaunching runs the gateway free in COMMUNITY mode. A
  service key that is not plain ASCII (the `bvk_…` placeholder of an example) is
  reported as malformed instead of as a network error. A leftover message that said
  the gateway does not start without a subscription and a service key is gone.
- **Example blocks that are pasted whole start free.** The optional key lines in
  the README and in the terminal guides (`export BIVELIO_SERVICE_KEY=bvk_…`, its
  PowerShell form and `export BIVELIO_LICENSE_KEY=…`) are commented out and marked
  OPTIONAL; pasted as written, the placeholder became the key and the gateway
  exited with code 1.
- **With the free Measure license, a failed entitlements fetch or a deleted service
  key no longer says "savings features disabled".** With Measure the gateway's
  levers keep working in both cases, and the lines say what is actually lost (the
  organization status refresh, or the usage reporting to your dashboard). With a
  paid license the lines and the behaviour are those of 1.2.3: the savings features
  switch off (fail-closed) and traffic keeps flowing.
- **`bvsala` says what it is doing in observe-only mode.** With
  `BVSALA_GATEWAY_OBSERVE_ONLY=1` the startup banner prints one observe-only line
  instead of "cache TTL tuning is the only one ON by default", and the exit summary
  explains a $0.00 saving by that mode, not by the TTL rule. The banner names the
  variable that turns the context elision dials on, and `bvsala <unknown command>`
  says the command does not exist before printing the help (exit code 1, as before).
- **The tarball is readable by every user, whatever the packer's umask.** A `prepack`
  step adds read permission for everyone to the published files, so a tarball packed
  from a tree created with umask 077 no longer installs files only their owner can
  read. Releases built by CI were not affected.

### Documentation and license texts

- **README and PyPI page.** They list what is on by default (exact cache,
  deduplication, local resolvers, prompt-cache placement, trimming of superseded
  tool results, compact serialization of the structured data you pass) and what you
  switch on. "Shared caches" is gone from the paid column: BiVelio hosts no cache.
  A cache shared by several machines is a store you run, through the `exactCache`
  option (three methods, `get`, `set`, `delete`, over a key-value store such as
  Redis), free and with no key. The README says that the package ships no compressor
  (compaction of JSON tool outputs is opt-in and lossless) and that no compression
  figure is published. It says that with Claude Code out of the box the gateway
  measures and the default lever saves nothing, because that lever only acts when
  the client asks for the 1-hour cache. The −82.76 % figure is stated with the
  opt-in it needs (`savings.cachePrefix: true`) and with what it was measured
  against (the layer itself without that option, 20 requests per arm).
- **Terminal guides in English.** The per-terminal guides in `docs/terminales`
  (shipped in the package) are in English, with the real log lines.
- **`LICENSE-CLOUD.md` §1 and `NOTICE`.** §1 now says that under a Measure license
  the software applies exactly the same saving levers as with no key, and that
  Measure usage is never billed and never part of any commission; under a paid
  license, trimming of superseded tool results only acts inside a tool loop on
  Anthropic through `AnthropicProvider`. "Shared caches" is removed from the list of
  Cloud Services in both files.
- **`SECURITY.md`, Availability.** The gateway section says that with the free
  Measure license the levers do not depend on the entitlements fetch, and that with
  a paid license a failed fetch switches them off, as in 1.2.3.
- **What a key ties you to, and the conditions of the headline figures.** The README,
  the PyPI page, `init`, `doctor` and `--help` say that a key, the free Measure key
  included, makes the layer depend on savings.bivelio.com: with `licenseServerUrl`, 72
  hours with no answer fail closed with `LicenseError` until it answers or you remove
  the key; the gateway with a service key needs it to start. With no key there is no
  such dependency. The 31.50 % / 75.08 % figures now say their workload (built from
  GSM8K questions, 30 % exact repeats) and that about 41 points of the 75.08 % are
  Anthropic's cache pricing. `--help` and the terminal guide describe cache TTL tuning
  as the code runs it: only on turns where a large part of the request is new, never
  on chained turns. A license that is expired, revoked or missing now says, in the SDK
  and in the gateway, that removing the key keeps the layer running free. The
  terminal guide says when cache TTL tuning is armed: by default with no key and
  with Measure, and with a paid license only if that license includes it
  (fail-closed).

## 1.2.3 — 2026-11-21 — fixes from the pre-launch audit

### Changed: what you will notice after upgrading

- **`layer.generate({ tools })` sends every tool you declare,** write and
  destructive tools included, as the framework adapters and untyped catalogues
  already did. Until now a catalogue that declared `risk` lost its write tools on
  any request that did not contain one of 11 verbs ("Refund order 4411" was sent
  without `refund_order`). The gate is now opt-in:
  `new ToolSelector({ withholdWriteTools: true })`. A write or destructive tool left
  out by the selector is never credited as a saving: it does not count in
  `tokens.eliminatedInput` or in `cost.*`, and the `tool-selector` trace lists it
  under `withheldWritesNotCredited`. If you set `maxTools`, it keeps pruning read
  tools exactly as before, and outside an action request the write tools are sent
  on top of them, so a request can carry more than `maxTools` tools.
- **The exact cache starts cold.** Its key generation moves from `n2` to `n3` (see
  the key fix below), so no entry written by an earlier version is read again:
  expect fewer exact hits for the first days. Old entries in Redis, KV or
  PostgreSQL stay until their TTL runs out.
- **The exact cache keeps capital letters.** The exact key and in-flight coalescing
  no longer merge questions that differ only in a capital that changes the meaning:
  `curl -O` and `curl -o`, `git branch -D` and `-d`, `5 MW` and `5 mW`, `3 Mb` and
  `3 MB`, `[A-Z]+` and `[a-z]+`, `Name` and `name`. Only the capital that opens a
  turn is still folded, along with accents, sentence punctuation and whitespace.
  Near-duplicates that differ in other capitals (ALL CAPS, a lower-cased proper
  noun) are now separate entries: expect fewer exact hits on those. An exact repeat
  always hits. The semantic cache (opt-in) is unchanged.
- **Requests that transform their own text are keyed verbatim.** When any turn,
  the system prompt included, asks to translate, rewrite, summarize, fix, convert,
  format or correct text, each turn enters the exact key as written, trimmed only at
  the ends: "Translate to French: I love Polish food" and "…polish food", or "Can you
  help me?" and "Can you help me!", never share a cached answer. The word list is
  wide on purpose; with one of those words in your system prompt, only exact
  repeats hit.
- **Empty answers and calls without a full usage counter are not cached.** They are
  served as before, but not written to the exact or semantic cache, so a repeat goes
  back to the provider. An endpoint that never reports usage therefore stops using
  the cache.
- **An HTTP 200 without an answer is an error.** A 2xx body that carries an error
  (`{"error": …}`, Anthropic's `{"type": "error"}`) or no completion (no
  `choices[0].message`, no `content`, no `finishReason`) makes `generate()` throw
  instead of returning empty text. Batch results are unchanged.
- **Models without a list price are `estimated`.** A model with no catalog row and
  none in `costModels` or `defaultCostModel` is still priced at the illustrative
  rate, but `cost.basis` is `"estimated"`, not `"measured"`, and a `price` trace
  carries `priceSource: "illustrative"`. Ids with `:` (`gpt-4o-mini:free`) and
  relatives whose suffix is not an alias of the same model (`gpt-4o-mini-tts`
  no longer takes `gpt-4o-mini`'s row) have no list price; dated,
  `-latest`, `-preview` and `-exp` ids keep their model's.
- **Random output and the current time are not served from cache.** A request
  whose user turns ask for random or freshly generated output (a random pick, a new
  UUID or password, a dice roll, a coin toss) or for the current time or date skips
  the exact and semantic cache. With `seed`, a random request is cacheable again; a
  time question never is. The phrases are in English and Spanish; a false positive
  costs one cache hit.
- **The arithmetic resolver answers only a bare question:** one user message, with
  no system prompt, no earlier turns, no tools and no structured data, phrased as a
  question with an operator. It declines dates, phone numbers, percentages, `2.500`,
  leading zeros, numbers a double cannot hold exactly, and results it cannot write
  exactly in nine decimals (`10 / 3`). A Mastra agent with `instructions` sends the
  question to the model. It also declines superscripts, subscripts, circled numbers
  and fraction characters: "What is 3² + 4²?" was answered locally as 74 and now goes
  to the model. The quickstart (`What is 2 + 2 * 3?` → `"8"`) is unchanged.

### Fixed

- **Exact-cache key.** Normalization no longer merges different code questions: text
  in backticks or code blocks is kept as written, a sign attached to what follows is
  an operator (`if (ok)` and `if (!ok)` are two questions), and quoted text keeps its
  case. It runs in linear time on adversarial input, and the tool selector's
  relevance folds backticks and case again.
- **`npm install` with current peers.** Installing next to `@anthropic-ai/sdk` 1.x
  or `gpt-tokenizer` 4 no longer fails with ERESOLVE: the optional peer ranges are
  now `>=0.103.0 <2` and `^3 || ^4`, and `bvsala init` picks the Anthropic SDK
  adapter for SDK 1.x. Projects on AI SDK 5, LangChain 0.3 or Mastra below 1.68
  still need `--legacy-peer-deps`; the README lists each adapter's minimum version.
- **Counting tokens with `gpt-tokenizer` is linear.** A long run of one kind of
  character (400 KB of spaces took 70 s) no longer blocks the process. Counts for
  text without such runs are unchanged; inside a run longer than 512 characters the
  count can be at most 2 tokens higher per 512 characters, never lower.
- **`content` as a list of parts.** OpenAI-compatible endpoints that return
  `content` as a list of parts (for example Mistral reasoning models), also when
  streaming, no longer fail with `TypeError: me.trim is not a function`: the answer
  is the text of the text parts.

### Gateway and `bvsala` CLI

- **Without a key the gateway meters locally.** In community mode every request is
  measured on this machine with the provider's usage: log line, exit summary and the
  local `/_bvsala` report routes. Only sending it to BiVelio needs
  `BIVELIO_SERVICE_KEY`. The exit summary counts the inference requests that went
  through, and `metering` in `/_bvsala/v1/status` is now always `true`. With
  `BVSALA_GATEWAY_USAGE_INJECT=1`, `include_usage` is injected without a key too.
- **Subscription traffic keeps its TTL.** The cache-write TTL lever (1h→5m) no
  longer touches Claude Max/Pro traffic: there is no write premium to save. Traffic
  billed per token is unchanged.
- **`bvsala claude` (and `qwen`, `goose`, `aider`) keeps the base URL you already
  had.** A pre-set `ANTHROPIC_BASE_URL` (`ANTHROPIC_HOST` for Goose,
  `OPENAI_BASE_URL` or `ANTHROPIC_API_BASE` for Aider) becomes the gateway's
  upstream, with a line that says so. One with a path prefix, or one that disagrees
  with `BVSALA_GATEWAY_UPSTREAM`, stops the wrapper with exit 1 and says why.
- **A provider cut mid-response reaches the client as a cut**, not as a complete
  body, and the request is counted as not metered with its reason.
- **The request path never changes the upstream host.** Repeated leading slashes
  are collapsed (a base URL ending in `/` works), an absolute-form target keeps only
  its path, and a target that would resolve to another origin, or is not a path
  (`OPTIONS *`), gets a 400 and is not forwarded.
- `--port=N` works like `--port N`; any other `--port…` form is an error.
- **`bvsala gateway` and `bvsala doctor` reject what they do not know.** An unknown
  or misspelled flag or a stray argument (`--upsteam`, `-p`, `--Port`) exits with 1,
  names the flag and suggests the closest one, instead of starting with defaults.
- `bvsala doctor` and the README no longer tie the levers to a PRO license: they run
  free, with no key. The same now holds for the gateway's startup lines,
  `bvsala --help` and the terminal guides: in community mode the levers are on and
  free, and the startup line names the full switch, `BVSALA_GATEWAY_ELISION=0`. Only
  with an organization license does that license's feature list apply.
- **Wrappers keep stdout clean.** `bvsala <terminal>` prints its banner, the
  terminal note and the per-request log on stderr, so
  `bvsala claude -p … --output-format json | jq` gets clean JSON. `bvsala gateway`
  on its own is unchanged.
- **Ctrl-C belongs to the agent.** Inside `bvsala aider`, `bvsala goose` or any
  wrapped agent that keeps running after Ctrl-C, the gateway stays up until the
  agent exits, then exits with the agent's code. SIGTERM is forwarded to the agent.
- **`bvsala gateway` always stops.** Open connections are cut 5 seconds after
  Ctrl-C, a stuck streaming response included, and a second Ctrl-C exits at once
  (code 130; 143 for SIGTERM).
- **`bvsala gemini`, `codex`, `opencode` and `kilo` keep the endpoint you already
  had** (`GOOGLE_GEMINI_BASE_URL`, `OPENAI_BASE_URL`, or a `baseURL` in the inline
  opencode/Kilo config), as `bvsala claude` already did: the gateway forwards
  there, or the wrapper stops with exit 1 and says why. For codex, opencode and
  Kilo the base URL must end in `/v1`.
- **Claude Code through `--upstream deepseek` is metered** and counted in the exit
  summary; before, every request was forwarded but reported as not metered.
- **`bvsala init` wires the cloud from the environment.** The code it prints or
  writes (and `examples/stacks`) has `licenseServerUrl` and `serviceAccountKey`
  enabled: with `BIVELIO_SERVICE_KEY` set, usage reaches the Savings Cloud dashboard
  and the license renews itself; with no keys, nothing is sent to BiVelio. The
  README's adapter snippets carry `licenseServerUrl` too.

### Python client

- `pyproject.toml` links the public repository, and the README's LICENSE link is an
  absolute GitHub URL (it was a 404 on pypi.org). From the extracted sdist, the
  parity tests are skipped with their reason instead of failing.

### Catalog

- List-price rows for `claude-fable-5-2` and `gemini-2.5-flash-lite` (list prices
  checked on 2026-11-19), so both are `measured` instead of `estimated`.
- List-price rows for `gpt-5.1`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-sol`,
  `gpt-6.2-astra`, `gemini-4-carbon`, `gemini-4-argon`, `gemini-4-neon` and
  `gemini-4-hydrogen`, with their Flex and Batch rates and the 1 December 2026 price
  step of Gemini 4 Carbon and Argon. Their dollar figures no longer fall back to the
  illustrative price.
- Claude Sonnet 5.5 cache reads are priced at $0.10 per million tokens ($0.05 in
  batches), following Anthropic's 2026-10-07 price cut: measured spend on Sonnet 5.5
  requests with cache hits no longer overstates the bill.
- GPT-5.6 Sol Flex and Batch savings are credited through 30 November 2026, the end
  date OpenAI publishes for its promotional price. They used to stop on 21 November.

### Docs

- README and website: "install it and it saves" refers to the SDK. With a coding
  agent, the local gateway meters your spend on your machine, and its cache-write
  TTL lever saves only when the client pays per token and asks for the one-hour
  cache. Claude Code on an API key asks for five minutes unless `promptCacheTtl` is
  set to `1h`.
- The npm README fits under the registry's 64 KiB limit, so the package page no
  longer ends mid-sentence: the 14 optional sections moved word for word to
  `docs/guias/` and the README links each one; "Licensing & privacy" now follows the
  prices. The first screen says what the package is, how to install it, what is free
  and what the paid cloud adds.
- `docs/terminales` (in the tarball): the "not metered" reasons, the TTL lever's
  scope and what community mode meters are up to date.
- `SECURITY.md` and `docs/PUBLISHING.md` say what is true today: the repository is
  public, every version since 1.0.0 carries npm provenance, the SBOM is attached to
  every GitHub Release, and the package is open core.

### Website (savings.bivelio.com)

- /pricing and /privacy are shared as "BiVelio Savings Layer" in the page title and
  the social card, in all 12 languages.
- A card payment whose Stripe events arrive out of order within the same second no
  longer leaves the customer without an active plan: the webhook reads the
  subscription fresh from Stripe before saving it.
- A seat change on a yearly plan keeps the license expiry at the end of the paid
  period, also when Stripe sends the billing period in the format used before API
  version 2025-03-31.
- On the Team plan, the license and the dashboard count at least the seats included
  in the plan, even if the quantity is lowered in the billing portal.
- A sign-up confirmation link that was already used (often by an email security
  scanner) or has expired lands on the sign-in page in your language and says that
  a confirmed account can sign in with email and password.
- The dashboard's install snippet reads the keys from the environment, and its
  closing note no longer says that the layer refuses to run without a license: it
  refuses only a key that is set but invalid.

## 1.2.2 — the three READMEs tell the same story

### Changed

- **PyPI**: the Python client's README opens with the brand, the measured evidence
  (0→95 % −82.76 %; 31.50 %/75.08 %) and the Zenodo DOI, and points to the
  repository's canonical README (the one npm shows).
- **npm**: the tarball's README includes the fix to the pricing dropdown (the
  current model with no commission first; the commission marked as legacy).

No code changes: same surface as 1.2.1.

## 1.2.1 — README revised for the community, paper v2.3-r1 linked

### Changed

- **README**: a first read of ~135 lines (hero, measured evidence, pitch, install in
  60 s, paper, Community/Cloud table) and the full manual folded in `<details>`; the
  paper link points to **v2.3-r1** (externally reviewed), and the 1.2.0 levers
  (`cachePrefix` and `crossProviderShadow`) are documented.
- `.zenodo.json` with the deposit's metadata (ready for the GitHub→Zenodo
  integration).

No code changes: same surface as 1.2.0.

## 1.2.0 — cache-aware prompt management, cross-provider shadow, live evidence

### Added

- **Cacheable-prefix reorder** (`savings.cachePrefix: true`, opt-in): lines of the leading
  `system` prompt that carry per-request content (ISO/RFC 2822 timestamps, UUID v4, epoch
  ms/s) move to the end of the header, and only the stable part is declared as the cache
  prefix — the provider's prefix cache can hit where a mutable token used to force a full
  miss plus a paid write on every call. The `cache-prefix` trace reports what moved; the
  saving stays the provider's. **Live A/B** (claude-haiku-4-5): 0 % → 95 % hit-rate,
  −82.8 % per request, measured with the provider's cache counters.
- **Cross-provider shadow** (`savings.crossProviderShadow: true`, measure-only): what
  THIS request's measured usage would have cost on DeepSeek/Qwen/GLM at list prices,
  published as `report.crossProviderShadow` (`basis: "shadow"`). Nothing is routed or
  billed; the alternative's quality is what the cascade's gate certifies.
- **Live experiments of the preregistered roadmap** (`pnpm` via the `experimentos.yml`
  workflow): the ρ curve (14.7 % / 23.7 %), the dedup × cache_control factorial (85.9 %
  with attribution) and the cascade non-inferiority (67.9 %, no quality loss on a golden
  list). Evidence in `benchmarks/evidencia/*-2026-11-15.json`; paper §6.6–6.9.

## 1.1.1 — corrected packaging text

- The Python client's README and module docstring no longer say "Commercial
  software … paid to run": they state the Apache-2.0 open-core license, matching
  the package and the gateway it talks to.
- The npm README no longer says "the repository is private" (it is public) and
  links the paper as v2.2.

## 1.1.0 — savings levers reach the batch surface, cache audit, cascade 2026

### Added

- **Cache-break audit.** The layer detects per-request content (ISO/RFC 2822
  timestamps, UUID v4, epoch ms/s) in the cacheable `system` prefix and reports it
  as a `cache-audit` trace plus a one-per-process warning: the diagnosis of a
  prompt cache that never hits, without rewriting the caller's prompt.
- **Levers inside the batch.** `layer.batches.submit()` now runs the same pure,
  lossless request-body levers as `generate()`: elision by supersession
  (default-on, `savings.elision: false` opts out) and tool-output compaction
  (opt-in, same as `generate()`). A batch item's prompt byte-equals the prompt
  `generate()` sends for the same request and toggle.
- **Intra-batch dedup** (opt-in `submit(…, { deduplicate: true })`): requests whose
  final provider body is identical are sent once and replayed from the first
  result; the summary counts the money once, over the sent executions, and reports
  a `deduplicated` count.
- **Cascade 2026.** The default model-cascade table now covers the current
  frontier's same-family cheap siblings (`gpt-5/5.2/5.4 → *-mini`,
  `claude-opus-5/-5-5 → claude-haiku-4-5`); `claude-sonnet-5/-5-5` stay without a
  default pair on purpose (r = 0.50 exact leaves no quality margin).

## 1.0.0 — the open-core release (Community mode)

### License

- The npm package is now **Apache-2.0** (LICENSE); the optional cloud services
  keep their own terms in LICENSE-CLOUD.md (§5 fields, §6 fees) and a NOTICE
  covers trademarks and attribution.

### Changed (breaking for the license contract)

- **Open core.** `createSavingsLayer({ provider })` without a `licenseKey` now
  runs on the COMMUNITY gate: every local saving lever on, zero telemetry, zero
  network. A license key that IS configured but invalid, expired or revoked
  still fails closed with `LicenseError`; only its absence stopped being an
  error.
- **Gateway starts with no keys.** `bvsala gateway` (and every `bvsala <agent>`
  wrapper) launches in COMMUNITY mode: local levers armed by default, local
  `/_bvsala` reports working, nothing sent to BiVelio. `BIVELIO_SERVICE_KEY`
  remains the (optional) door to the cloud dashboard, org entitlements and
  metering.

### Added

- **Gemini protocol in the gateway**: `:generateContent` and
  `:streamGenerateContent` (SSE with `alt=sse` and newline-delimited JSON) are
  metered from `usageMetadata` (implicit-cache discount, thinking tokens as
  output), plus the `bvsala gemini` wrapper (`GOOGLE_GEMINI_BASE_URL`).
- **Chinese providers and local servers as first-class upstreams**:
  `--upstream deepseek | qwen | glm | moonshot | minimax | openrouter | ollama |
  vllm | lmstudio`; DeepSeek rewrites Anthropic traffic to its `/anthropic`
  endpoint automatically.
- **Catalog**: list-price rows for deepseek-flash / deepseek-v4-pro (peak rates,
  the conservative side), qwen3.8 / qwen3.7 / qwen-flash / qwen-plus and
  glm-5.3 (+flash); cache-write premium is 1× for Chinese providers. Moonshot and
  MiniMax stay out until their official pages are verifiable.
- **Cursor recipe** (Settings → Models → OpenAI API Base URL, BYOK) and a
  **Claude Desktop MCP recipe** in `bvsala doctor`, plus new terminal guides
  (Gemini CLI, Cursor, DeepSeek, Ollama/vLLM/LM Studio).

## 0.6.0-rc.1 — SDK release candidate

This prerelease adds opt-in, customer-operated persistence while preserving the
0.5 API compatibility baseline. Existing in-memory defaults remain in place. It
is not a final release or a live-SLA claim.

### Added

- `SemanticCacheStore`, shared `SemanticCalibrationJournal` and
  `SemanticCacheSafety` for interchangeable semantic-cache backends.
- `ConstraintMemoryStore` for durable value-constraint learning, with a local
  write-through `Set` and no provider-call retry on storage failure.
- Exact-cache and semantic-cache reference behavior, coordinated breakpoint
  learning and calibration across instances.
- `requestTimeoutMs` and `signal` in `generate` and `generateStream`, with
  `RequestTimeoutError` and no cache or learning writes for incomplete answers.
- Exact-tokenizer loading only for the encodings used by the requested or served
  model, avoiding unrelated cold-start work without changing token accounting.
- Anthropic history normalization that preserves empty assistant turns with an
  explicit `(empty)` text block instead of dropping their role.
- PostgreSQL integration coverage, including real concurrency and 100,000-record
  local benchmark evidence.

### Compatibility and requirements

- Node.js `>=20.19.0`.
- Existing 0.5 APIs remain available; this minor only adds reviewed APIs.
- `@bivelio/persistence-postgres` is a separate package. The core SDK has no new
  runtime dependency and does not require PostgreSQL.

## 0.1.0-rc.1 — PostgreSQL persistence release candidate

### Added

- `PgExactCache` with TTL, defensive copies and deletion.
- `PgCacheBreakpointStore` with versions and compare-and-set.
- `PgSemanticCache` with vector search, hard identity filters and transactional,
  idempotent calibration.
- `PgConstraintMemoryStore` with idempotent durable hints.
- Manual idempotent migrations:
  - `001_exact_and_breakpoints.sql`
  - `002_semantic_cache.sql`
  - `003_constraint_memory.sql`

### Requirements

- Node.js `>=20.19.0`.
- `@bivelio/savings-layer >=0.6.0-rc.1 <1`.
- `pg >=8.23.1 <9` as a required peer of this package only.
- The PostgreSQL vector extension for semantic caching.

### Isolation, failure behavior and rollback

- Durable keys are scoped by the relevant tenant, permissions, provider, model,
  contract or namespace. No production connection or migration runs automatically.
- Reads/writes have bounded timeouts. Storage errors do not create cache hits or
  repeat a provider call. Transaction clients are not released with work pending.
- Exact and semantic records can contain customer content and derived embeddings;
  constraint hints contain only a hash and timestamp.
- Rollback is opt-out: remove the injected stores. Migrations are additive and do
  not require destructive down migrations.

### Dependency hygiene

The lockfile and clean consumers are audited by `rc:verify`. This RC updates
Vitest and vulnerable direct/transitive packages, including Zod, Undici, Vite,
Tinypool, esbuild, Hono, langsmith, body-parser, nanoid, PostCSS and source-map-js.
`pg` types are no longer leaked into persistence declarations, and persistence
ships no sourcemaps.

### Verification scope

The RC includes local unit/integration, concurrency, migration, clean-consumer
and 100,000-record benchmark evidence. Production latency, backup/restore and a
customer canary remain separate release gates.
