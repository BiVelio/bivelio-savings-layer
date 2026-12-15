# Claude Code with DeepSeek (an endpoint in Anthropic's format)

DeepSeek publishes an endpoint compatible with the Anthropic protocol
(`https://api.deepseek.com/anthropic`): the gateway rewrites `/v1/messages` to
`/anthropic/v1/messages` automatically, so Claude Code talks to DeepSeek without
touching its configuration **[V] in a test** (`test/gateway-gemini.test.ts`).

Why it is worth it: `deepseek-flash` cache reads cost $0.006/1M at peak and
$0.003/1M off-peak, and its off-peak input $0.15/1M — the most aggressive cheap
sibling for Claude traffic.

## Recipe

```bash
bvsala gateway --upstream deepseek --port 8402
ANTHROPIC_BASE_URL=http://127.0.0.1:8402 \
ANTHROPIC_AUTH_TOKEN="$DEEPSEEK_API_KEY" \
ANTHROPIC_MODEL=deepseek-flash \
claude
```

## Notes

- It is metered at list price for `deepseek-flash` and `deepseek-v4-pro` (the
  catalog prices them at PEAK, the conservative side: off-peak is half).
- `deepseek-chat` (the classic alias) has no row of its own: it is forwarded and
  the log says "not metered". Use `deepseek-flash`.
- Cache TTL tuning, the gateway's default lever, has nothing to save here:
  DeepSeek's Anthropic endpoint ignores `cache_control` and reports
  `cache_creation_input_tokens` as 0 (its
  [Anthropic API guide](https://api-docs.deepseek.com/guides/anthropic_api),
  read on 2026-11-22), so there is no cache-write premium to lower and no saving
  is credited on this traffic. DeepSeek caches on its own: its cache hits show
  up as `cache↓` in the log line and are metered at the peak hit price, like
  the rest of the row: $0.006/1M for `deepseek-flash` and $0.044/1M for
  `deepseek-v4-pro` ([pricing page](https://api-docs.deepseek.com/quick_start/pricing),
  read on 2026-12-15; up to catalogue 2026-12-14 both rows used $0.003/1M).
- The quality of the model is your business: the gateway does not route by
  quality, it only meters what you send it.
