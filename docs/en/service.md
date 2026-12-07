# Running as a service

This page explains how Hameau keeps running without a terminal: the launchd agents on macOS, what happens after a restart, where the data lives, and what to do on Linux.

## launchd on macOS

`npm run service:install` (or `scripts/service.sh install`) builds the interface and installs launchd agents in `~/Library/LaunchAgents`. It is macOS only. Running it again is safe: it rewrites and reloads the agents.

| Agent | Role | Restart |
| --- | --- | --- |
| `local.hameau` | Serves the build (`dist/`) and the daemon on `127.0.0.1:7420` | Always, 10 seconds after it stops |
| `local.herdr.server` | Only when herdr is installed. Starts `herdr server` at login, unless a server already runs (started by the herdr client, for example) | Only after a crash. A deliberate stop (`herdr server stop`) or a server already running restarts nothing |

herdr is optional. Without it, only `local.hameau` is written, and your Claude Code sessions show up through their hooks, read-only. The script looks for herdr in `HERDR_BIN`, then in your `PATH`, then in `~/.local/bin/herdr`. Install herdr, then run `npm run service:install` again to add the second agent.

- Both agents go through a login shell (`zsh -l`), so herdr's terminals inherit your environment (`PATH`, Homebrew) rather than launchd's minimal one.
- The `node` binary is pinned at install time (an nvm shim is resolved to the real binary). Run `npm run service:install` again after you change your Node.js version.
- With `HAMEAU_HTTP=off npm run service:install`, the build is skipped and the service runs socket-only: no TCP port, no Bureau.
- The settings you set at install time (`HAMEAU_PORT`, `HAMEAU_HOME`, `HAMEAU_HTTP` and a few others, see [Environment variables](cli.md#environment-variables)) are written into the agent.

| Command | What it does |
|---|---|
| `npm run service:restart` | Rebuilds the interface and restarts `local.hameau` after a change. Browser sessions stay valid: the token doesn't change |
| `npm run service:status` | Shows the state of both agents (state, pid, last exit code) |
| `npm run service:uninstall` | Unloads and removes both agents. A running herdr server keeps running |

Logs are in `~/Library/Logs/hameau/`: `hameau.log` for the daemon, `herdr-server.log` for herdr.

Dev mode uses port `7421` for the API, `5173` for Vite and the folder `~/.config/hameau-dev`, so it can run next to the service. See [Dev mode](cli.md#dev-mode).

## After a Mac restart

The daemon starts again at login. The herdr server starts again empty: Claude Code sessions don't reopen by themselves. Resume each one with:

```bash
claude --resume <session id>
```

A resumed session keeps its first name.

## The data folder

All of Hameau's data lives in **one folder**, `HAMEAU_HOME`, by default `~/.config/hameau`, where every version has written: nothing moves on an update. Each file derives from it and keeps its own variable to place it elsewhere (see [Environment variables](cli.md#environment-variables)).

| File | Contents |
|---|---|
| `token` | The local token (`0600`) |
| `hameau.sock` | The daemon's Unix socket (`0600`) |
| `config.json` | Your mission boards, the building name, the interface language |
| `cloud.json` | Links to team servers, with their device tokens |
| `roster.json` | First names and sessions already seen |
| `declarations.json` | What sessions declared |
| `account.json` | The account as last described by the linked servers |
| `costs-sent.json` | Ticket keys and days already sent to a team server |
| `hooks/` | The installed copy of the hook script |
| `bin/` | The installed copy of the `hameau` command |

The folder is `0700`. At start, the daemon tightens it if needed and makes the files holding secrets or personal data `0600`. See [Security and privacy](security.md#the-socket-for-hameaus-own-tools).

Attachments live in `~/.cache/hameau/uploads` unless you set `HAMEAU_HOME`, in which case they go to `$HAMEAU_HOME/uploads`.

## Linux

The daemon works on Linux. There is no service script yet: `scripts/service.sh` is macOS only, and a systemd unit is planned. Meanwhile, build once and run `npm start` with the tool of your choice (a terminal, tmux, your own systemd user unit):

```bash
npm install
npm run build
npm start
```

Then install the hooks with `npm run hooks:install` and open the Bureau with `npm run open`.
