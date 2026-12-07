import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Every file the daemon writes goes through writeFileAtomic (server/files.ts): an unpredictable
// temporary name, a symlink followed, private files 0600 whatever was there before.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hameau-writes-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const real = path.join(tmp, "dotfiles", "account.json");
fs.mkdirSync(path.dirname(real), { recursive: true });
fs.writeFileSync(real, "{}", { mode: 0o644 });
fs.chmodSync(real, 0o644);
fs.mkdirSync(path.join(tmp, "cfg"));
process.env.HAMEAU_ACCOUNT_FILE = path.join(tmp, "cfg", "account.json");
fs.symlinkSync(real, process.env.HAMEAU_ACCOUNT_FILE);
// A planted symlink at the old fixed temporary name must not be followed.
const victim = path.join(tmp, "victim");
fs.writeFileSync(victim, "untouched");
fs.symlinkSync(victim, `${process.env.HAMEAU_ACCOUNT_FILE}.tmp`);
process.env.HAMEAU_CLOUD_FILE = path.join(tmp, "cfg", "cloud.json");
process.env.HAMEAU_UPLOADS = path.join(tmp, "uploads");

const { refreshAccount } = await import("./account.ts");
const { saveUpload } = await import("./uploads.ts");

test("account.json: written atomically through its symlink, 0600, never through a planted temporary name", async () => {
  await refreshAccount();
  assert.ok(fs.lstatSync(process.env.HAMEAU_ACCOUNT_FILE!).isSymbolicLink(), "the link stays a link");
  assert.equal(fs.statSync(real).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(real, "utf8")), {});
  assert.equal(fs.readFileSync(victim, "utf8"), "untouched");
  assert.deepEqual(fs.readdirSync(path.dirname(real)), ["account.json"], "no temporary file left");
});

test("an upload: 0600, nothing left beside it", async () => {
  const saved = await saveUpload(Buffer.from("bonjour"), "note.txt", "text/plain");
  assert.equal(fs.statSync(saved.path).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(saved.path, "utf8"), "bonjour");
  assert.deepEqual(fs.readdirSync(process.env.HAMEAU_UPLOADS!), [saved.name]);
});
