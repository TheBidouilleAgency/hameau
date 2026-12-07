#!/usr/bin/env node
// Hameau daemon: sources (herdr, Claude Code hooks) -> neutral agents -> HTTP + Server-Sent Events,
// plus the optional one-way publication to the village.
// Runs directly with Node >= 24 (native TypeScript type stripping).

import fs from "node:fs";
import path from "node:path";
import { SOCKET } from "./herdr.ts";
import { costsAcceptedBy, startAccountWatch, ticketPrefixesFor } from "./account.ts";
import { startCostPublisher } from "./costs.ts";
import { ensurePrivateDir, tightenPrivateFiles } from "./files.ts";
import { herdrHost } from "./sources/herdr.ts";
import { startPublisher } from "./publish.ts";
import { LocalAuth, TOKEN_FILE, UPDATE_HOOKS } from "./auth.ts";
import { refreshInstalledCopies } from "./sources/install.ts";
import { SOCKET_FILE, listenSocket, prepareSocket, removeSocket } from "./socket.ts";
import { EventStreams } from "./sse.ts";
import { Live } from "./live.ts";
import { runAction } from "./actions.ts";
import { HOST, type App } from "./routes.ts";
import { makeServer } from "./router.ts";
import { ROOT } from "./static.ts";
import { privateFiles } from "./paths.ts";
import { cleanUploads, referencedUploads } from "./uploads.ts";
import { httpEnabled } from "./mode.ts";
import { locate } from "./transcripts.ts";

const HOOK_SOURCE = path.join(ROOT, "hooks", "hameau-hook.sh");

const PORT = Number(process.env.HAMEAU_PORT || 7420);
const POLL_MS = Number(process.env.HAMEAU_POLL_MS || 2000);
/** HAMEAU_HTTP=off: the socket only, no TCP port, no Bureau (server/mode.ts). */
const HTTP = httpEnabled();

// Created at the first start (0600), re-read when it changes: see server/auth.ts.
// The token's folder: private. One left open by an older version or a umask of 002 (0775, common on
// Linux) is tightened rather than refused (refusing would loop under launchd while hooks drop
// everything); if others could write to it, the token is replaced, it may have been read or swapped.
let configDir: ReturnType<typeof ensurePrivateDir>;
try {
  configDir = ensurePrivateDir(path.dirname(TOKEN_FILE));
} catch (e) {
  console.error(`dossier de configuration refusé : ${(e as Error).message}`);
  process.exit(1);
}
const auth = new LocalAuth(TOKEN_FILE);
if (configDir === "wasWritable") {
  auth.rotate();
  console.error(`${path.dirname(TOKEN_FILE)} était modifiable par d'autres comptes : resserré en 0700, jeton local remplacé`);
}
// Files with device tokens, names and missions: 0600, whatever older versions or the umask left.
for (const f of tightenPrivateFiles(privateFiles())) console.log(`fichier resserré en 0600 : ${f}`);

/** The daemon also holds [::1]:PORT: only then are `localhost` and `[::1]` accepted as Host. */
let ipv6 = false;

const host = herdrHost();

const streams = new EventStreams();

// A rotated token ends every session, including the streams already open: they reconnect, get a
// 401, and the page shows how to open Hameau again.
auth.onChange(() => streams.closeAll());

let publisher: { changed: () => void };
const live = new Live({
  host,
  tick: () => {
    try {
      auth.current(); // notices a rotation even when no request comes in
    } catch (e) {
      console.error(`jeton local illisible : ${(e as Error).message}`);
    }
  },
  changed: (state) => {
    streams.broadcast("state", state);
    publisher.changed();
  },
});
publisher = startPublisher(() => live.state.agents, ticketPrefixesFor);
// Consumption numbers per ticket: only to links whose option covers them (server/costs.ts).
const costs = startCostPublisher({ prefixes: ticketPrefixesFor, accepted: costsAcceptedBy });

let refreshAccountNow: () => void = () => {};
const app: App = {
  auth,
  port: PORT,
  host,
  live,
  streams,
  http: HTTP,
  act: (body) =>
    runAction({ host, live, auth, hookSource: HOOK_SOURCE, costsTick: () => void costs.tick(), refreshAccount: () => refreshAccountNow() }, body),
};

if (HTTP) listenTcp();
else console.log(`hameau → socket seul (HAMEAU_HTTP=off) : pas de port TCP, pas de Bureau  (herdr : ${SOCKET})`);

const serverSock = makeServer(app, { socket: true, ipv6: () => ipv6 });
let socketIno: number | undefined;
try {
  await prepareSocket(SOCKET_FILE);
  await listenSocket(serverSock, SOCKET_FILE);
  socketIno = fs.lstatSync(SOCKET_FILE).ino;
  console.log(`socket local : ${SOCKET_FILE}`);
} catch (e) {
  console.error(`socket local impossible (${SOCKET_FILE}) : ${(e as Error).message}`);
  process.exit(1);
}
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(sig, () => {
    removeSocket(SOCKET_FILE, socketIno);
    process.exit(0);
  });
}

// Hook scripts and `hameau` commands copied by an older version send no token and would be refused
// from now on: replace those copies (only Hameau's own files, never ~/.claude/settings.json).
try {
  for (const f of refreshInstalledCopies(path.join(ROOT, "hooks"))) console.log(`copie mise à jour depuis le dépôt : ${f}`);
} catch (e) {
  console.error(`copies des hooks non mises à jour : ${(e as Error).message} — ${UPDATE_HOOKS}`);
}

function listenTcp() {
  // 127.0.0.1:PORT for the browser; [::1]:PORT too, so that nobody else can take it and catch what a
  // browser sends to `localhost`; the Unix socket for our own tools (server/socket.ts).
  const tcp = { socket: false, ipv6: () => ipv6 };
  const server4 = makeServer(app, tcp);
  server4.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "EADDRINUSE") {
      console.error(`port ${PORT} déjà utilisé (une autre instance de Hameau ? 'npm run dev' utilise 7421)`);
      process.exit(1);
    }
    throw e;
  });
  server4.listen(PORT, HOST, () => {
    console.log(`hameau → http://${HOST}:${PORT}  (herdr : ${SOCKET})`);
  });

  const server6 = makeServer(app, tcp);
  server6.on("error", (e: NodeJS.ErrnoException) => {
    ipv6 = false;
    console.error(
      e.code === "EADDRINUSE"
        ? `[::1]:${PORT} est déjà pris par un autre programme : seul 127.0.0.1:${PORT} est accepté (pas localhost)`
        : `[::1]:${PORT} indisponible (${e.code ?? e.message}, IPv6 coupé ?) : seul 127.0.0.1:${PORT} est accepté (pas localhost)`,
    );
  });
  server6.listen({ port: PORT, host: "::1", ipv6Only: true }, () => {
    ipv6 = true;
  });
}

refreshAccountNow = startAccountWatch(() => live.schedule(0));
host.watch(() => live.schedule());
void live.refresh();
// herdr only emits pane.agent_status_changed per-pane, and hook-only sessions can go quiet:
// a light poll covers both.
setInterval(live.refresh, POLL_MS);

// Attached files: kept while a conversation the interface shows still names them, else deleted
// past 30 days or when the folder outgrows 500 MB (server/uploads.ts). First pass once the state
// is filled, then every 6 hours.
async function sweepUploads() {
  try {
    const transcripts = live.state.agents.map((a) => (a.sessionId ? locate(a.sessionId) : null)).filter((f): f is string => !!f);
    const { removed, bytes } = await cleanUploads({ referenced: await referencedUploads(transcripts) });
    if (removed.length) console.log(`pièces jointes effacées : ${removed.length} (${Math.round(bytes / 1024 / 1024)} Mo)`);
  } catch (e) {
    console.error(`nettoyage des pièces jointes : ${(e as Error).message}`);
  }
}
setTimeout(() => void sweepUploads(), 60_000).unref();
setInterval(() => void sweepUploads(), 6 * 3600_000).unref();
