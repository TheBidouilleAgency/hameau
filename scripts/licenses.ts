// The licenses of what Hameau ships: every production dependency (package-lock.json, dev-only ones
// excluded) must be under a license of the allow-list, all compatible with Apache-2.0 and none
// copyleft. Fails otherwise. `--list` prints them (for NOTICE and a release's third-party file),
// `--notices <file>` writes each one's license text, taken from node_modules.

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
export const ALLOWED = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "BlueOak-1.0.0", "CC0-1.0", "Unlicense"]);

interface LockEntry {
  version?: string;
  license?: string;
  dev?: boolean;
  devOptional?: boolean;
}

export interface Dep {
  name: string;
  version: string;
  license: string;
  dir: string;
}

export function productionDeps(lockFile = path.join(ROOT, "package-lock.json")): Dep[] {
  const lock = JSON.parse(fs.readFileSync(lockFile, "utf8")) as { packages: Record<string, LockEntry> };
  return Object.entries(lock.packages)
    .filter(([k, v]) => k && !v.dev && !v.devOptional)
    .map(([k, v]) => ({ name: k.slice(k.lastIndexOf("node_modules/") + "node_modules/".length), version: v.version ?? "?", license: v.license ?? "UNKNOWN", dir: k }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "(MIT OR Apache-2.0)" is fine when one side is allowed; "MIT AND GPL-3.0" only when all are. */
export function allowed(expr: string): boolean {
  const e = expr.replace(/[()]/g, " ").trim();
  if (/ OR /i.test(e)) return e.split(/ OR /i).some((x) => allowed(x));
  if (/ AND /i.test(e)) return e.split(/ AND /i).every((x) => allowed(x));
  return ALLOWED.has(e.trim());
}

function licenseText(dir: string): string | null {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return null;
  const f = fs.readdirSync(full).find((x) => /^(licen[cs]e|copying)(\.|$)/i.test(x));
  return f ? fs.readFileSync(path.join(full, f), "utf8").trim() : null;
}

if (import.meta.main) {
  const deps = productionDeps();
  const bad = deps.filter((d) => !allowed(d.license));
  if (process.argv.includes("--list")) for (const d of deps) console.log(`${d.name}@${d.version}\t${d.license}`);
  const out = process.argv[process.argv.indexOf("--notices") + 1];
  if (process.argv.includes("--notices") && out) {
    const parts = deps.map((d) => `${"=".repeat(78)}\n${d.name}@${d.version} (${d.license})\n${"=".repeat(78)}\n${licenseText(d.dir) ?? `License: ${d.license} (no license file in the package)`}\n`);
    fs.writeFileSync(out, `Third-party software shipped in Hameau's built interface (dist/)\n\n${parts.join("\n")}`);
    console.log(`${deps.length} avis écrits dans ${out}`);
  }
  const counts = new Map<string, number>();
  for (const d of deps) counts.set(d.license, (counts.get(d.license) ?? 0) + 1);
  console.log(`licences de production : ${deps.length} paquets, ${[...counts].map(([l, n]) => `${l} ${n}`).join(", ")}`);
  if (bad.length) {
    console.error(`licence hors de la liste autorisée :\n  ${bad.map((d) => `${d.name}@${d.version} : ${d.license}`).join("\n  ")}`);
    process.exit(1);
  }
}
