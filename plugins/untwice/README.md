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

Claude Code installs the plugin from a clone of the whole source repository. To keep most of those files off your disk, run these two commands in your shell instead (the download is the same size):

    claude plugin marketplace add BiVelio/bivelio-savings-layer --sparse .claude-plugin plugins
    claude plugin install untwice@untwice

## Source and license

The same skill is in the npm package `@bivelio/savings-layer`. Source: https://github.com/BiVelio/bivelio-savings-layer. License: Apache-2.0 (see LICENSE). UnTwice is software owned by BiVelio Inc.
