import { test } from "node:test";
import assert from "node:assert/strict";
import { describeScope, expandPath, inScope, normalizeScope, suggestFolders, tildePath } from "./scope.ts";

const H = "/Users/me";

test("nothing is published without an include", () => {
  assert.equal(inScope("/Users/me/dev/acme", { include: [], exclude: [] }, H), false);
  assert.equal(inScope(null, { include: ["~"], exclude: [] }, H), false);
});

test("a folder covers its subfolders, on whole segments", () => {
  const s = { include: ["~/dev/acme"], exclude: [] };
  assert.equal(inScope("/Users/me/dev/acme", s, H), true);
  assert.equal(inScope("/Users/me/dev/acme/web/src", s, H), true);
  assert.equal(inScope("/Users/me/dev/acme-perso", s, H), false);
  assert.equal(inScope("/Users/me/code/hameau", s, H), false);
  assert.equal(inScope("/Users/me", s, H), false);
});

test("the deepest rule wins", () => {
  const s = { include: ["~/dev", "~/dev/acme/rh/public"], exclude: ["~/dev/acme/rh"] };
  assert.equal(inScope("/Users/me/dev/acme/web", s, H), true);
  assert.equal(inScope("/Users/me/dev/acme/rh/paie", s, H), false);
  assert.equal(inScope("/Users/me/dev/acme/rh/public/site", s, H), true);
});

test("the home folder", () => {
  assert.equal(inScope("/Users/me", { include: ["~"], exclude: [] }, H), true);
  assert.equal(inScope("/tmp/x", { include: ["~"], exclude: [] }, H), false);
});

test("paths", () => {
  assert.equal(expandPath("~/dev/x/", H), "/Users/me/dev/x");
  assert.equal(tildePath("/Users/me/dev/x", H), "~/dev/x");
  assert.equal(tildePath("/Users/me", H), "~");
  assert.deepEqual(normalizeScope({ include: [" ~/dev/x/ ", "/Users/me/dev/x", "relative", 3 as unknown as string] }, H), { include: ["~/dev/x"], exclude: [] });
  assert.match(describeScope({ include: [], exclude: [] }), /rien/);
});

test("suggestions", () => {
  assert.deepEqual(suggestFolders(["/Users/me/dev/acme/web", "/Users/me/code/hameau/server", "/Users/me", null, "/tmp"], H), ["~/code/hameau", "~/dev/acme"]);
});
