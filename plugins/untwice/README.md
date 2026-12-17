# UnTwice plugin for Claude

This plugin adds one skill, `savings-mode`. The skill is a single Markdown file of instructions: answer first and briefly, read only the slice of a file you need, filter command output at the source, batch independent tool calls, suggest `/compact` at a natural break, and never skip tests or safety checks to save tokens. It aims to make the five-hour window and the weekly cap of a subscription last longer. Its effect has not been measured yet, so no figure is promised.

## What it runs, sends and stores

Nothing. The plugin contains no program, no script, no hook, no MCP server and no binary. It installs no package, has no telemetry and makes no network request. The skill loads in chat, Cowork and Claude Code.

## Use

Ask Claude for "savings mode". In Claude Code you can also run `/untwice:savings-mode`.

## Install in Claude Code

From your shell (Claude Code 2.1.292 or later):

    claude plugin install untwice --marketplace BiVelio/bivelio-savings-layer

Or inside a session (2.1.275 or later):

    /plugin install untwice --marketplace BiVelio/bivelio-savings-layer

## Source and licence

The same skill is in the npm package `@bivelio/savings-layer`. Source: https://github.com/BiVelio/bivelio-savings-layer. Licence: Apache-2.0 (see LICENSE). UnTwice is software owned by BiVelio Inc.
