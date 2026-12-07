// Builds the release archive: release/hameau-<version>.tar.gz (+ .sha256), installable with Node 24
// alone, no `npm install`. The daemon needs no npm package at run time; the Bureau is built in
// advance (dist/), and the notices of the dependencies it bundles go in THIRD_PARTY_NOTICES.txt.
//
// Contents: the files tracked by git at HEAD (a clean tree is required), dist/, and the notices,
// under hameau-<version>/. Install from it: see docs/en/quickstart.md, "From a release archive".

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const run = (cmd: string, args: string[], cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] }).toString();

const version = (JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string }).version;
const name = `hameau-${version}`;
const allowDirty = process.argv.includes("--allow-dirty");

if (!allowDirty && run("git", ["status", "--porcelain"]).trim()) {
  console.error("arbre de travail modifié : commite ou mets de côté d'abord (ou --allow-dirty pour un essai)");
  process.exit(1);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "hameau-package-"));
const stage = path.join(work, name);
try {
  // 1. The tracked files, exactly as committed.
  fs.mkdirSync(stage);
  const tar = path.join(work, "src.tar");
  run("git", ["archive", "--format=tar", "-o", tar, "HEAD"]);
  run("tar", ["-xf", tar, "-C", stage]);
  fs.rmSync(tar);

  // 2. The Bureau, built from this tree.
  run("npm", ["run", "-s", "build"]);
  fs.cpSync(path.join(ROOT, "dist"), path.join(stage, "dist"), { recursive: true });

  // 3. The licenses of what dist/ bundles (production dependencies only).
  run(process.execPath, [path.join(ROOT, "scripts", "licenses.ts"), "--notices", path.join(stage, "THIRD_PARTY_NOTICES.txt")]);

  // 4. The archive, reproducible enough: sorted names, no owner, fixed mode.
  const outDir = path.join(ROOT, "release");
  fs.mkdirSync(outDir, { recursive: true });
  const archive = path.join(outDir, `${name}.tar.gz`);
  const tarArgs = ["-czf", archive, "-C", work];
  if (os.platform() === "linux") tarArgs.unshift("--sort=name", "--owner=0", "--group=0", "--numeric-owner");
  else tarArgs.unshift("--uid", "0", "--gid", "0");
  run("tar", [...tarArgs, name], ROOT);
  const sum = crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
  fs.writeFileSync(`${archive}.sha256`, `${sum}  ${name}.tar.gz\n`);
  console.log(`${path.relative(ROOT, archive)} (${Math.round(fs.statSync(archive).size / 1024)} Kio)\nsha256 ${sum}`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
