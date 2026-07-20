# Post to X

Post a tweet or a multi-tweet thread to **X/Twitter** from text or a file — as a
skill for Claude Code (and any agent that supports skills — OpenCode, Codex,
Cursor). It drives the real x.com web UI with Playwright instead of the API,
because X removed the free API in Feb 2026 (pay-per-use: $0.015/post, $0.20 with
a link).

```
Login once (manual) → parse text/thread → headed dry-run → [user OK] → post
```

> ⚠️ Automated posting is against X's ToS and can get an account flagged. This is
> for **low-volume, human-paced self-posting** (a release thread, a build-in-public
> update), not a bulk bot. Always dry-run first.

## How it works

1. **Login once** — opens the real Chrome binary (trusted, avoids X's "browser
   not trusted" block), you log in by hand, the session persists to
   `~/.config/post-to-x/x-profile`.
2. **Compose** — parses a single tweet (`--text`) or a thread file (`**N/M**`
   markers, `---` separators, or one tweet), attaches images.
3. **Dry-run gate** — types the whole thread into the X composer *without sending*
   so you can eyeball it, then posts for real on your OK.

## Install

```bash
npx add-skill Gamma-Software/post-to-x-skill           # all detected agents
npx add-skill Gamma-Software/post-to-x-skill --global  # globally
```

Or manually:

```bash
git clone https://github.com/Gamma-Software/post-to-x-skill.git
ln -s "$PWD/post-to-x-skill" ~/.claude/skills/post-to-x   # or copy it
```

Then, once, inside the skill dir:

```bash
npm install                       # Playwright driver
node scripts/post-x.mjs check     # preflight: Node / Playwright / Chrome / login
node scripts/post-x.mjs login     # authenticate (real Chrome, manual)
```

Run `check` any time to verify prerequisites — it prints ✓/✗ per item with the
fix for each, and exits non-zero until everything is ready.

## Usage

Ask your agent to "post this thread to X" (auto-triggers on the `description` in
`SKILL.md`) or run `/post-to-x`. Directly:

```bash
node scripts/post-x.mjs post --text "shipping day 🚀"
node scripts/post-x.mjs post --file thread.md --headed --dry-run   # preview
node scripts/post-x.mjs post --file thread.md                      # send
node scripts/post-x.mjs post --file thread.md --image a.png --image b.png
```

Missing image paths stop the command before the browser opens, so requested
media is never silently omitted.

## Optional Source Context

When a post is based on public X/Twitter research, keep the research step
separate from the final post step. A source tool such as the TweetClaw OpenClaw
plugin can collect public context first:

```bash
openclaw plugins install clawhub:@xquik/tweetclaw
```

Use `openclaw plugins install npm:@xquik/tweetclaw` when the npm fallback is
required.

Before running this skill, reduce any source output to a short source packet:

- canonical post or profile URL
- public text or summary used as evidence
- author handle
- capture time
- visible metrics or reply/quote context when relevant
- caveats such as truncation, deleted posts, or stale metrics

Use that packet only to draft the local tweet or thread. This skill still owns
the parse gate, headed dry-run, final text, media attachments, and explicit
post approval.

Xquik is an independent third-party service. Not affiliated with X Corp.
"Twitter" and "X" are trademarks of X Corp.

| Agent | Global path | Project path |
|-------|-------------|--------------|
| Claude Code | `~/.claude/skills/post-to-x/` | `.claude/skills/post-to-x/` |
| OpenCode | `~/.config/opencode/skill/post-to-x/` | `.opencode/skill/post-to-x/` |
| Codex | `~/.codex/skills/post-to-x/` | `.codex/skills/post-to-x/` |
| Cursor | `~/.cursor/skills/post-to-x/` | `.cursor/skills/post-to-x/` |

## Structure

```
post-to-x-skill/
├── SKILL.md              # the skill (frontmatter + procedure)
├── scripts/post-x.mjs    # the poster (login / post / dry-run)
└── package.json          # playwright dependency
```

## Requirements

- **Node 18+**
- **Google Chrome** installed (the trusted binary the script drives via
  `channel: "chrome"`)
- **Playwright** (`npm install` in the skill dir — driver only, no browser
  download)

## Limitations

- **X only.** LinkedIn, Mastodon, and Bluesky still have free APIs — use a
  scheduler (Postiz, Buffer, Typefully) for those.
- **Brittle by design.** It depends on X's `data-testid`s; if X reworks the
  composer, update the selectors in `scripts/post-x.mjs`.

## License

MIT
