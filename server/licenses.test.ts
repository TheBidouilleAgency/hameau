import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { allowed, productionDeps } from "../scripts/licenses.ts";

test("license expressions: allowed ones pass, copyleft and unknown fail", () => {
  for (const ok of ["MIT", "ISC", "Apache-2.0", "(MIT OR GPL-3.0)", "MIT AND BSD-3-Clause"]) assert.ok(allowed(ok), ok);
  for (const bad of ["GPL-3.0", "AGPL-3.0-only", "MPL-2.0", "UNKNOWN", "MIT AND GPL-2.0", "SEE LICENSE IN LICENSE"]) assert.ok(!allowed(bad), bad);
});

test("only production dependencies count: a dev-only GPL package does not fail the check", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hameau-lic-"));
  const lock = path.join(dir, "package-lock.json");
  fs.writeFileSync(lock, JSON.stringify({ packages: { "": {}, "node_modules/a": { version: "1.0.0", license: "MIT" }, "node_modules/b": { version: "2.0.0", license: "GPL-3.0", dev: true }, "node_modules/a/node_modules/c": { version: "3.0.0", license: "MPL-2.0" } } }));
  const deps = productionDeps(lock);
  assert.deepEqual(deps.map((d) => [d.name, d.license]), [["a", "MIT"], ["c", "MPL-2.0"]]);
  assert.deepEqual(deps.filter((d) => !allowed(d.license)).map((d) => d.name), ["c"]);
  fs.rmSync(dir, { recursive: true });
});

test("the repository's own production dependencies are all allowed", () => {
  assert.deepEqual(productionDeps().filter((d) => !allowed(d.license)), []);
});
