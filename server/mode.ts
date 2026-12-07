// HAMEAU_HTTP=off: the daemon listens on its Unix socket only. No TCP port at all, so no Bureau and
// nothing a browser could reach; hooks, the `hameau` command and native clients work as usual.

const OFF = new Set(["off", "0", "false", "no", "non"]);

/** The TCP port and the Bureau are on, unless HAMEAU_HTTP says off. */
export function httpEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !OFF.has((env.HAMEAU_HTTP ?? "").trim().toLowerCase());
}

export const HTTP_OFF = "Bureau coupé (HAMEAU_HTTP=off) : le démon n'écoute que sur son socket";
