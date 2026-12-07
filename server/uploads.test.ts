import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Clean-up of attached files (review A3), in a temporary folder.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hameau-uploads-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.HAMEAU_UPLOADS = path.join(tmp, "uploads");
const { cleanUploads, referencedUploads, UPLOAD_GRACE_MS } = await import("./uploads.ts");

const DAY = 24 * 3600_000;
const NOW = Date.now();
let n = 0;
function put(dir: string, ageMs: number, size = 10, name?: string): string {
  const file = name ?? `20261105-120000-${(++n).toString(16).padStart(6, "0")}-f.png`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), Buffer.alloc(size));
  const t = new Date(NOW - ageMs);
  fs.utimesSync(path.join(dir, file), t, t);
  return file;
}
const left = (dir: string) => fs.readdirSync(dir).sort();

test("age: older than 30 days goes, unless a visible conversation still names it", async () => {
  const dir = path.join(tmp, "a");
  const old = put(dir, 40 * DAY);
  const named = put(dir, 40 * DAY);
  const recent = put(dir, 2 * DAY);
  const foreign = put(dir, 400 * DAY, 10, "notes-perso.png");
  const r = await cleanUploads({ dir, referenced: new Set([named]), now: NOW });
  assert.deepEqual(r.removed, [old]);
  assert.deepEqual(left(dir), [named, recent, foreign].sort(), "a file Hameau did not name is never touched");
});

test("size: past the cap, the oldest go first; never a named one, never one just attached", async () => {
  const dir = path.join(tmp, "b");
  const a = put(dir, 5 * DAY, 100);
  const b = put(dir, 4 * DAY, 100);
  const c = put(dir, 3 * DAY, 100);
  const d = put(dir, UPLOAD_GRACE_MS / 2, 100);
  const r = await cleanUploads({ dir, referenced: new Set([a]), now: NOW, maxBytes: 250 });
  assert.deepEqual(r.removed, [b, c], "a is named; d was just attached (its prompt may not be sent yet)");
  assert.equal(r.bytes, 200);
  assert.deepEqual(left(dir), [a, d].sort());
});

test("referencedUploads: names read from the transcripts, even across a slice boundary", async () => {
  const name = "20261201-093000-abcdef-capture_ecran.png";
  const t1 = path.join(tmp, "t1.jsonl");
  // A transcript longer than one 4 MB slice, the name right across the edge.
  const pad = "x".repeat(4 * 1024 * 1024 - 20);
  fs.writeFileSync(t1, `${pad}[Image #1] : /h/.cache/hameau/uploads/${name}\n`);
  const t2 = path.join(tmp, "t2.jsonl");
  fs.writeFileSync(t2, JSON.stringify({ message: { content: "Pièce jointe : /h/.cache/hameau/uploads/20261202-101010-012345.pdf" } }) + "\n");
  const got = await referencedUploads([t1, t2, path.join(tmp, "missing.jsonl")]);
  assert.ok(got.has(name) && got.has("20261202-101010-012345.pdf"), [...got].join(" "));
});
