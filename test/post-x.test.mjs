import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const script = resolve("scripts/post-x.mjs");

function withTempDir(run) {
  const directory = mkdtempSync(join(tmpdir(), "post-to-x-test-"));
  try {
    run(directory);
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

test("rejects a missing image declared in a thread file", () => {
  withTempDir((directory) => {
    const thread = join(directory, "thread.md");
    writeFileSync(thread, "A post with required media.\n_image: missing.png_\n");

    const result = spawnSync(
      process.execPath,
      [script, "post", "--file", thread, "--parse-only"],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /image file not found/);
    assert.match(result.stderr, /missing\.png/);
    assert.doesNotMatch(result.stdout, /Parsed/);
  });
});

test("rejects a missing image supplied on the command line", () => {
  const missing = resolve("missing-global-image.png");
  const result = spawnSync(
    process.execPath,
    [script, "post", "--text", "A post", "--image", missing, "--parse-only"],
    { encoding: "utf8" },
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /image file not found/);
  assert.match(result.stderr, /missing-global-image\.png/);
  assert.doesNotMatch(result.stdout, /Parsed/);
});

test("accepts an existing image during parse-only validation", () => {
  withTempDir((directory) => {
    const image = join(directory, "image.png");
    writeFileSync(image, "");

    const result = spawnSync(
      process.execPath,
      [script, "post", "--text", "A post", "--image", image, "--parse-only"],
      { encoding: "utf8" },
    );

    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /Parsed 1 tweet/);
    assert.match(result.stdout, /1 img/);
  });
});
