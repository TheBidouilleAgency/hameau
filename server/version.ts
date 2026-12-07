// The daemon's own version, from package.json, read once. Reported by GET /api/health and `hameau status`.

import fs from "node:fs";
import path from "node:path";

function read(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export const DAEMON_VERSION = read();
