// `npm run spec:check` must fail as soon as the committed schemas and shared/protocol.ts disagree.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./lib.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hameau-spec-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const SCRIPT = path.join(ROOT, "scripts", "spec.ts");
const check = (dir: string) => {
  try {
    execFileSync(process.execPath, [SCRIPT, "--check"], { env: { ...process.env, HAMEAU_SPEC_DIR: dir }, stdio: "pipe" });
    return { ok: true, err: "" };
  } catch (e) {
    return { ok: false, err: String((e as { stderr?: Buffer }).stderr) };
  }
};
const copy = (name: string) => {
  const dir = path.join(tmp, name);
  fs.cpSync(path.join(ROOT, "docs", "spec", "schema"), dir, { recursive: true });
  return dir;
};

test("the committed schemas match the types", () => {
  assert.deepEqual(check(path.join(ROOT, "docs", "spec", "schema")), { ok: true, err: "" });
});

test("a schema edited by hand, removed, or one too many: spec:check fails and says which", () => {
  const edited = copy("edited");
  const f = path.join(edited, "PublicBuilding.schema.json");
  const s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.properties.extra = { type: "string" };
  fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n");
  const a = check(edited);
  assert.equal(a.ok, false);
  assert.match(a.err, /différent des types : PublicBuilding\.schema\.json/);

  const missing = copy("missing");
  fs.rmSync(path.join(missing, "HameauState.schema.json"));
  assert.match(check(missing).err, /manquant : HameauState\.schema\.json/);

  const extra = copy("extra");
  fs.writeFileSync(path.join(extra, "Old.schema.json"), "{}");
  assert.match(check(extra).err, /en trop : Old\.schema\.json/);
});
