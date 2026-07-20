#!/usr/bin/env node
// post-x.mjs — post a tweet or a thread to X/Twitter by driving the real web UI
// with Playwright, reusing a browser session you logged into once by hand.
//
// Why the browser and not the API: X killed the free API (Feb 2026 — pay-per-use,
// $0.015/post, $0.20 if it contains a link). This posts through x.com itself.
// To get past X's "browser not trusted" check it uses the *real* Chrome binary
// (channel: "chrome"), strips the automation flags, and reuses a persistent
// profile you authenticated once. ToS-gray + brittle by nature — this is for
// low-volume, human-paced self-posting, not a bulk bot.
//
// Usage:
//   node post-x.mjs login                       # once — log in by hand, session persists
//   node post-x.mjs post --text "hello world"   # single tweet
//   node post-x.mjs post --file thread.md       # a thread (see formats below)
//   node post-x.mjs post --file t.md --image a.png --image b.png   # attach to tweet 1
//   node post-x.mjs post --file t.md --dry-run --headed            # compose, don't send
//
// Thread file formats (auto-detected):
//   • `**N/M**` markers per tweet (build-in-public style), or
//   • tweets separated by a line containing only `---`, or
//   • no separators → the whole file is one tweet.
// Per-tweet images: a line `_image: path_` or a markdown `![](path)` inside a tweet.
// Stripped automatically: `> …` blockquotes, `# …` headings, `_(…chars…)_` notes.
//
// Flags: --auth/--profile <dir>, --pw <playwright entry>, --headed, --dry-run,
//        --parse-only, --min-delay <s>, --max-delay <s>.

import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

// ---------- args ----------
const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
};
const opts = (name) => // repeatable
  argv.reduce((a, v, i) => (v === `--${name}` && argv[i + 1] ? [...a, argv[i + 1]] : a), []);
const flag = (name) => argv.includes(`--${name}`);

const PROFILE_DIR = resolve(
  opt("profile", opt("auth", `${homedir()}/.config/post-to-x/x-profile`)),
);
const PW_ENTRY = opt("pw"); // optional explicit path to playwright/index.js
const MIN_DELAY = Number(opt("min-delay", "4")) * 1000;
const MAX_DELAY = Number(opt("max-delay", "9")) * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(MIN_DELAY + Math.random() * (MAX_DELAY - MIN_DELAY));

// ---------- playwright ----------
function launchOpts(headless) {
  return {
    headless,
    channel: "chrome", // real Chrome → trusted binary, avoids "browser not trusted"
    args: ["--disable-blink-features=AutomationControlled"],
    ignoreDefaultArgs: ["--enable-automation"],
    viewport: { width: 1280, height: 900 },
  };
}
async function hideWebdriver(ctx) {
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });
}
async function loadPlaywright() {
  const tryImport = async (spec) => {
    try {
      const m = await import(spec);
      const pw = m.chromium ? m : (m.default ?? m);
      return pw?.chromium ? pw.chromium : null;
    } catch {
      return null;
    }
  };
  // 1) explicit --pw path  2) bare 'playwright' (skill's own node_modules)
  let chromium = null;
  if (PW_ENTRY && existsSync(resolve(PW_ENTRY)))
    chromium = await tryImport(pathToFileURL(resolve(PW_ENTRY)).href);
  if (!chromium) chromium = await tryImport("playwright");
  if (!chromium) {
    console.error(
      "✗ playwright not found. Install it in the skill dir (`npm install`) or pass\n" +
        "  --pw <path to node_modules/playwright/index.js>. Requires Google Chrome installed.",
    );
    process.exit(1);
  }
  return chromium;
}

// ---------- preflight (`check`) ----------
async function doCheck() {
  const rows = [];
  const add = (name, ok, detail) => rows.push({ name, ok, detail });

  // Node
  const major = Number(process.versions.node.split(".")[0]);
  add("Node ≥ 18", major >= 18, `v${process.versions.node}`);

  // Playwright resolvable
  let chromium = null;
  try {
    const tryImport = async (spec) => {
      const m = await import(spec);
      return m.chromium ? m.chromium : m.default?.chromium ?? null;
    };
    if (PW_ENTRY && existsSync(resolve(PW_ENTRY)))
      chromium = await tryImport(pathToFileURL(resolve(PW_ENTRY)).href);
    if (!chromium) chromium = await tryImport("playwright");
  } catch {
    /* handled below */
  }
  add("Playwright installed", !!chromium, chromium ? "" : "run `npm install` in the skill dir");

  // Google Chrome present (channel it drives). Check known install paths + launchable.
  const chromePaths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", // macOS
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable", // linux
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", // windows
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  let chromeOk = chromePaths.some((p) => existsSync(p));
  if (!chromeOk && chromium) {
    // definitive test: try to launch the chrome channel headless
    try {
      const ctx = await chromium.launchPersistentContext(
        `${homedir()}/.config/post-to-x/.probe`,
        { headless: true, channel: "chrome" },
      );
      await ctx.close();
      chromeOk = true;
    } catch {
      chromeOk = false;
    }
  }
  add("Google Chrome", chromeOk, chromeOk ? "" : "install Google Chrome (channel:\"chrome\")");

  // Logged-in session
  const loggedIn = existsSync(`${PROFILE_DIR}/Default`);
  add("X session (login)", loggedIn, loggedIn ? PROFILE_DIR : "run `node scripts/post-x.mjs login`");

  console.log("Preflight — post-to-x\n");
  for (const r of rows)
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
  const allOk = rows.every((r) => r.ok);
  console.log(`\n${allOk ? "✓ ready to post." : "✗ resolve the ✗ items above, then re-run `check`."}`);
  process.exit(allOk ? 0 : 1);
}

// ---------- input parsing ----------
function extractImages(chunk, baseDir) {
  const images = [];
  const kept = [];
  for (const line of chunk.split("\n")) {
    const t = line.trim();
    if (/^\*\*\d+\/\d+\*\*/.test(t)) continue; // "**1/5** …"
    if (/^_\(.*chars.*\)_$/i.test(t)) continue; // char-count note
    if (/^>/.test(t)) continue; // blockquote (DRAFT banners)
    if (/^#{1,6}\s/.test(t)) continue; // markdown heading
    let m = t.match(/^_image:\s*(.+?)\s*_$/i) || t.match(/^!\[[^\]]*\]\(([^)]+)\)$/);
    if (m) {
      const p = m[1].trim();
      images.push(isAbsolute(p) ? p : resolve(baseDir, p));
      continue;
    }
    kept.push(line);
  }
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text, images };
}
function parseInput() {
  const text = opt("text");
  const globalImgs = opts("image").map((p) => resolve(p));
  if (text) return [{ text: text.trim(), images: globalImgs }];

  const file = opt("file");
  if (!file) {
    console.error("✗ give --text \"…\" or --file <thread.md>");
    process.exit(1);
  }
  const raw = readFileSync(resolve(file), "utf8");
  const baseDir = dirname(resolve(file));
  let tweets;
  if (/\*\*\d+\/\d+\*\*/.test(raw)) {
    tweets = raw
      .split(/^\s*---\s*$/m)
      .filter((s) => /\*\*\d+\/\d+\*\*/.test(s))
      .map((s) => extractImages(s, baseDir))
      .filter((t) => t.text);
  } else {
    const parts = raw.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean);
    tweets = (parts.length ? parts : [raw])
      .map((s) => extractImages(s, baseDir))
      .filter((t) => t.text);
  }
  if (globalImgs.length && tweets[0]) tweets[0].images.push(...globalImgs);
  return tweets;
}

function validateImages(tweets) {
  const missing = [
    ...new Set(
      tweets.flatMap((tweet) => tweet.images).filter((image) => !existsSync(image)),
    ),
  ];
  if (!missing.length) return;
  console.error(`✗ image file not found:\n${missing.map((image) => `  ${image}`).join("\n")}`);
  process.exit(1);
}

// ---------- commands ----------
async function doLogin() {
  const chromium = await loadPlaywright();
  mkdirSync(PROFILE_DIR, { recursive: true });
  console.log("→ opening x.com in real Chrome — log in by hand; keep the window open.");
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, launchOpts(false));
  await hideWebdriver(ctx);
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto("https://x.com/login", { waitUntil: "domcontentloaded" });
  console.log("… waiting for login to complete (up to 5 min)…");
  try {
    await page.waitForSelector(
      '[data-testid="SideNav_NewTweet_Button"], [aria-label="Post"], [data-testid="tweetTextarea_0"]',
      { timeout: 300000 },
    );
  } catch {
    console.error("✗ didn't detect a logged-in state in time. Re-run `login`.");
    await ctx.close();
    process.exit(1);
  }
  console.log(`✓ logged in — session persisted in ${PROFILE_DIR}`);
  await ctx.close();
}

async function doPost(tweets) {
  const chromium = await loadPlaywright();
  if (!existsSync(PROFILE_DIR)) {
    console.error(`✗ no session at ${PROFILE_DIR}. Run \`login\` first.`);
    process.exit(1);
  }
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, launchOpts(!flag("headed")));
  await hideWebdriver(ctx);
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto("https://x.com/compose/post", { waitUntil: "domcontentloaded" });

  // The compose modal AND the timeline's inline composer both expose
  // tweetTextarea_0 → scope to the compose dialog to avoid ambiguity.
  await page.locator('[data-testid="tweetTextarea_0"]').first().waitFor({ timeout: 20000 }).catch(() => {});
  const root = (await page.locator('[role="dialog"]').count())
    ? page.locator('[role="dialog"]').last()
    : page;

  const firstBox = root.locator('[data-testid="tweetTextarea_0"]').first();
  try {
    await firstBox.waitFor({ timeout: 20000 });
  } catch {
    console.error("✗ composer didn't load — session may be expired. Re-run `login`.");
    await ctx.close();
    process.exit(1);
  }

  for (let i = 0; i < tweets.length; i++) {
    const box = root.locator(`[data-testid="tweetTextarea_${i}"]`).first();
    if (i > 0) {
      await root.locator('[data-testid="addButton"]').last().click();
      await box.waitFor({ timeout: 10000 });
    }
    await box.click();
    await box.type(tweets[i].text, { delay: 12 }); // real keystrokes → char counter updates
    for (const img of tweets[i].images) {
      const fileInputs = root.locator('[data-testid="fileInput"]');
      await fileInputs.nth(i).setInputFiles(img).catch(async () => {
        await fileInputs.last().setInputFiles(img);
      });
      await sleep(1500);
    }
    await humanPause();
  }

  if (flag("dry-run")) {
    console.log("… --dry-run: composed but NOT posting. Window stays open 30s.");
    await sleep(30000);
    await ctx.close();
    return;
  }

  await root.locator('[data-testid="tweetButton"], [data-testid="tweetButtonInline"]').first().click();
  await firstBox.waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
  console.log(`✓ posted ${tweets.length} tweet(s).`);
  await sleep(2000);
  await ctx.close();
}

// ---------- main ----------
if (cmd === "check") {
  await doCheck();
} else if (cmd === "login") {
  await doLogin();
} else if (cmd === "post") {
  const tweets = parseInput();
  if (!tweets.length) {
    console.error("✗ nothing to post — check --text / --file.");
    process.exit(1);
  }
  validateImages(tweets);
  console.log(`Parsed ${tweets.length} tweet(s):`);
  tweets.forEach((t, i) => {
    const over = t.text.length > 280 ? "  ⚠️ >280" : "";
    console.log(`\n[${i + 1}/${tweets.length}] (${t.text.length} chars${t.images.length ? `, ${t.images.length} img` : ""})${over}`);
    console.log(t.text.replace(/^/gm, "  "));
    t.images.forEach((im) => console.log(`  📎 ${im}`));
  });
  if (flag("parse-only")) process.exit(0);
  await doPost(tweets);
} else {
  console.error(
    "Usage:\n" +
      "  node post-x.mjs check                     # verify prerequisites\n" +
      "  node post-x.mjs login                     # authenticate once (manual)\n" +
      "  node post-x.mjs post --text \"…\"  |  --file <thread.md>  [--image <p>]…\n" +
      "         [--headed] [--dry-run] [--parse-only] [--profile <dir>] [--pw <path>]",
  );
  process.exit(1);
}
