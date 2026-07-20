---
name: post-to-x
description: Post a tweet or a multi-tweet thread to X/Twitter from text or a file by driving the real x.com web UI with Playwright (reused browser session, no paid API). Trigger when the user says "post this to X", "tweet this", "post a thread on X/Twitter", "publish this on X", "share this on Twitter", or wants to auto-post to X without the paid API.
---

# Post to X

Publishes a tweet or thread to X/Twitter by driving **x.com in a real browser**,
not the API. X removed the free API in Feb 2026 (pay-per-use: $0.015/post, $0.20
with a link), so this reuses a browser session you log into **once by hand** and
posts through the site itself. It uses the real Chrome binary + strips the
automation flags to get past X's "browser not trusted" check.

```
Login once (manual) → parse text/thread → compose in a headed dry-run → [user OK] → post for real
```

> **ToS + risk.** Automated posting is against X's ToS and can get an account
> flagged. This is for **low-volume, human-paced self-posting** — a release
> thread, a build-in-public update — not a bulk bot. Always dry-run first, keep
> delays human, and never post on the user's behalf without an explicit go.

## 0. Onboarding — run `check` first

**Always start here.** The `check` command is the preflight gate: it verifies every
prerequisite and tells you exactly what's missing, so you never hit a cryptic
failure mid-post.

```bash
node scripts/post-x.mjs check
```

It checks four things and prints ✓/✗ per line:

| Check | Fix if ✗ |
|-------|----------|
| **Node ≥ 18** | upgrade Node |
| **Playwright installed** | `cd <skill-dir> && npm install` (driver only — no browser download) |
| **Google Chrome** | install Google Chrome — the trusted binary it drives via `channel:"chrome"` (not just Chromium) |
| **X session (login)** | run the login step below |

Resolve every ✗ and re-run `check` until it prints `✓ ready to post.` Only then
proceed. Do NOT skip to `post` — a missing prereq surfaces as an opaque Playwright
error otherwise.

### Login (the one manual step)

If `check` flags the session, authenticate once — opens real Chrome, the user logs
in by hand (password + 2FA), the session persists to `~/.config/post-to-x/x-profile`
and is reused for every later post:

```bash
node scripts/post-x.mjs login
```

The login window waits up to 5 min for a logged-in state.

## 1. Prepare the content

Accept either inline text or a file:

- **Single tweet** — `--text "…"`.
- **Thread file** — `--file <path>`. Tweet boundaries are auto-detected:
  1. `**N/M**` markers per tweet (build-in-public `x-thread.md` style), else
  2. tweets separated by a line containing only `---`, else
  3. no separators → the whole file is one tweet.
- **Images** — per tweet, add a line `_image: path_` or `![](path)` inside that
  tweet; or attach to the first tweet with repeatable `--image <path>`. X takes
  up to 4 per tweet. Paths are relative to the file. Missing paths stop before
  the browser opens; never continue without requested media.
- Auto-stripped: `> …` blockquotes (DRAFT banners), `# …` headings, `_(…chars…)_`
  notes.

Keep each tweet ≤ 280 chars — the script prints the count and flags any over.

### Optional public source packet

If the user asks to base a post on public X/Twitter research, keep the source
capture separate from posting. For example, TweetClaw can be installed as an
OpenClaw source plugin when the user needs public post, profile, reply, media,
or monitor context:

```bash
openclaw plugins install clawhub:@xquik/tweetclaw
```

Use `openclaw plugins install npm:@xquik/tweetclaw` when the npm fallback is
required.

Before composing, reduce source output to a compact packet with canonical URL,
public text or summary, author handle, capture time, visible metrics or
reply/quote context, and caveats. Do not paste private account material,
session data, cookies, API keys, or unreviewed raw exports into the draft. Use
the packet only to inform the local tweet or thread; this skill still owns the
parse gate, browser compose, dry-run, media attachments, and final approval.

Xquik is an independent third-party service. Not affiliated with X Corp.
"Twitter" and "X" are trademarks of X Corp.

## 2. Dry-run (mandatory gate)

Always compose visibly **without sending** first, so the user sees the real
thread in the X composer:

```bash
node scripts/post-x.mjs post --file thread.md --headed --dry-run
```

It types every tweet into the compose modal (adding thread posts via the "+"
button), attaches images, then holds 30 s and closes — nothing is posted. Show
the user; get an explicit OK.

## 3. Post for real

Only after the user approves, drop `--dry-run`:

```bash
node scripts/post-x.mjs post --file thread.md          # or --text "…"
node scripts/post-x.mjs post --file thread.md --image shot.png --headed
```

`--headed` shows the browser; default is headless. The script clicks X's
"Post all" (thread) / "Post" (single) and confirms the composer closed.

## 4. Validate

- **Parse gate** — `--parse-only` prints the parsed tweets + char counts + image
  paths and exits. Run it whenever the file format is non-obvious.
- **Dry-run gate** — the headed compose above is the real proof it will post
  correctly; skipping it has shipped a broken thread before (ambiguous selectors,
  wrong tweet split).
- **Session gate** — if the composer never loads, the session expired → re-run
  `login`.

## 5. Report

Tell the user: how many tweets posted (or composed, for a dry-run), any tweet
over 280, images attached, and the profile dir used. If a selector failed, say
which step and that X's UI likely changed (the `data-testid`s in `post-x.mjs`
are the brittle part).

## Notes

- Selectors used: `tweetTextarea_<i>`, `addButton`, `fileInput`, `tweetButton` —
  scoped to the compose `[role="dialog"]`. Update these in `scripts/post-x.mjs`
  if X reworks the composer.
- The session lives in `~/.config/post-to-x/x-profile` (override `--profile`).
  It's outside the repo — never commit it.
- X only; LinkedIn/Mastodon/Bluesky have free APIs — use a scheduler (Postiz,
  Buffer, Typefully) for those instead of scraping.
