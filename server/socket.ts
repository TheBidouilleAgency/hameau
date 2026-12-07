// The daemon's Unix socket: how our own tools (hook script, `hameau` command, `npm run open`, the
// desktop app) reach it. The socket file is 0600 inside a 0700 folder owned by this user, so only
// this user can connect: the file permission is the authentication, and no token travels.
//
// Why not TCP with the token: when the daemon is down (restart, reboot, crash, Hameau stopped with
// its hooks left installed), anyone on the machine can listen on 127.0.0.1:PORT and would receive
// the token from every hook that fires. A socket path in a private folder can't be taken over.

import fs from "node:fs";
import type http from "node:http";
import net from "node:net";
import path from "node:path";
import { ensurePrivateDir } from "./files.ts";
import { paths } from "./paths.ts";

export const SOCKET_FILE = paths.socket();

/** True if something accepts connections on this socket path. */
export function socketAnswers(file: string, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const c = net.connect(file);
    const done = (v: boolean) => {
      c.destroy();
      resolve(v);
    };
    c.setTimeout(timeoutMs, () => done(false));
    c.once("connect", () => done(true));
    c.once("error", () => done(false));
  });
}

/**
 * Gets the path ready: its folder private (or this throws: folder of another account, or writable
 * by others); a socket left by a daemon that died is removed, but only once nothing answers on it;
 * a live socket (another instance) or anything that isn't a socket is never touched.
 */
/** sun_path holds 104 bytes on macOS and the BSDs, 108 on Linux, NUL included. */
export const SOCKET_PATH_MAX = process.platform === "linux" ? 107 : 103;

export async function prepareSocket(file = SOCKET_FILE): Promise<void> {
  if (Buffer.byteLength(file) > SOCKET_PATH_MAX) {
    throw new Error(`chemin trop long pour un socket (${Buffer.byteLength(file)} octets, ${SOCKET_PATH_MAX} au plus ici) : choisis un chemin plus court avec HAMEAU_SOCKET (dans un dossier à toi, en 0700)`);
  }
  ensurePrivateDir(path.dirname(file));
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st) return;
  if (!st.isSocket()) throw new Error(`${file} existe et n'est pas un socket : retire-le à la main`);
  if (await socketAnswers(file)) throw new Error(`une autre instance de Hameau répond déjà sur ${file}`);
  fs.unlinkSync(file);
}

/** Listens on the socket and makes it 0600 (the 0700 folder already keeps others out meanwhile). */
export function listenSocket(server: http.Server, file = SOCKET_FILE): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(file, () => {
      server.off("error", reject);
      try {
        fs.chmodSync(file, 0o600);
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  });
}

/** Removes the socket at exit, if it is still the one this process created. */
export function removeSocket(file: string, ino: number | undefined) {
  try {
    if (ino !== undefined && fs.lstatSync(file).ino === ino) fs.unlinkSync(file);
  } catch {
    /* already gone */
  }
}
