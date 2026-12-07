# Quick start

This page installs Hameau on macOS, shows your first Claude Code session in the Bureau, and covers Linux, herdr, updates and what to do when nothing shows up.

## Prerequisites

- **Node.js 24 or later.** The server runs TypeScript directly with Node's built-in type stripping.
- **Claude Code**, signed in as usual.
- **git**, to get the code.
- **macOS** is recommended: the background service uses launchd. Linux runs the daemon (see [Linux](#linux)). Windows is not supported.
- **herdr** is optional. Without it you see every session, read-only. See [With herdr](#with-herdr).

## Install on macOS

```bash
git clone https://github.com/TheBidouilleAgency/hameau.git && cd hameau
npm install
npm run service:install
npm run hooks:install
npm run open
```

What each step does:

1. `npm run service:install` builds the interface and installs a launchd agent, `local.hameau`, that keeps the daemon running on `127.0.0.1:7420`, starts it at login and restarts it if it stops. See [Running as a service](service.md).
2. `npm run hooks:install` adds Hameau's hook to `~/.claude/settings.json`. It makes a backup first and keeps your other hooks. It also installs the `hameau` command. You can do the same from the Bureau: **Settings → Install the hooks** (the Bureau offers it on first launch).
3. `npm run open` opens the Bureau in your browser with a one-time code. You can also run `hameau open` once the hooks are installed.

## See your first session

Sessions that were already open pick up the hooks the next time they start. Start a new one:

```bash
cd ~/dev/my-project
claude
```

Send it a message. A new agent appears in the Bureau with a first name, at a desk in the open space, and its conversation is listed on the left.

Check that everything runs:

```bash
npm run status
```

It prints the daemon and protocol versions, the socket, whether the Bureau is on, whether herdr is connected, whether the hooks are installed, how many agents it sees and which team servers the machine is linked to. Its output is in French for now. `hameau status --json` prints the same thing as JSON. It exits with code `1` when the daemon does not answer.

## Without launchd

To run the daemon in a terminal instead of as a service:

```bash
npm install
npm run build
npm start
```

Then, in another terminal:

```bash
npm run hooks:install
npm run open
```

The daemon stops when you close that terminal. While it is stopped, hook events are dropped: Claude Code keeps working, Hameau just doesn't see what happens.

## From a release archive

Each [release](https://github.com/TheBidouilleAgency/hameau/releases) has an archive, `hameau-<version>.tar.gz`,
with the Bureau already built and the notices of what it bundles (`THIRD_PARTY_NOTICES.txt`). It needs Node 24
and nothing else: no `npm install`, no build tools.

```bash
curl -LO https://github.com/TheBidouilleAgency/hameau/releases/download/v0.6.0/hameau-0.6.0.tar.gz
curl -LO https://github.com/TheBidouilleAgency/hameau/releases/download/v0.6.0/hameau-0.6.0.tar.gz.sha256
shasum -a 256 -c hameau-0.6.0.tar.gz.sha256
tar -xzf hameau-0.6.0.tar.gz && cd hameau-0.6.0
npm run service:install   # or: npm start
npm run hooks:install
npm run open
```

Keep the folder where it is: the service and the hooks run from it. To update, extract the new version next to
it, then run the same commands from the new folder.

## Linux

The daemon works on Linux: `npm run build`, then `npm start`, under the tool of your choice (a terminal, tmux, your own systemd unit). `npm run service:install` is macOS only. A systemd unit is planned. `hameau open` uses `xdg-open`.

## With herdr

[herdr](https://herdr.dev) is a terminal host. When your Claude Code sessions run inside it, Hameau can:

- **drive** them: reply, interrupt, pick an option in a permission or question dialog;
- **read their screen**, in color;
- **hire**: start a new Claude Code session from the Bureau.

Install herdr, then run `npm run service:install` again. The script finds herdr (in `HERDR_BIN`, in your `PATH`, or in `~/.local/bin/herdr`) and adds a second launchd agent, `local.herdr.server`, that starts `herdr server` at login.

## Update

```bash
git pull
npm install
npm run service:restart
npm run hooks:install
```

Restart the service **before** you run `npm run hooks:install`. The hook script only talks to the daemon's socket, and a new script may not talk to an old daemon: its events would be lost until the restart. `npm run hooks:install` warns you when nothing answers on the socket. The daemon also replaces its installed copies of the hook script and the `hameau` command with the repository's version each time it starts.

If you changed your Node.js version, run `npm run service:install` again: the service pins the `node` binary it found at install time.

## Nothing shows up

1. Run `npm run status`. If it says Hameau is not running, start it: `npm run service:install`, or `npm start` in a terminal.
2. If the hooks are "non installés" (not installed) or the script is old, run `npm run hooks:install`.
3. Start a **new** Claude Code session. Sessions that were already open don't have the hooks yet.
4. Open **Settings** in the Bureau: the hooks section shows when the last event arrived ("no event received yet", "last event 12 s ago").
5. If `settings.json` still runs an old hook script from somewhere else, the settings say so, and `npm run hooks:install` fixes it.
6. If you changed `HAMEAU_HOME` or `HAMEAU_SOCKET` for the service, set the same value in the environment of your Claude Code sessions. The hook looks for the socket in the same place.
7. Read the logs in `~/Library/Logs/hameau/hameau.log`.
