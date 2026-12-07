#!/bin/zsh
# Install / remove the launchd agents that keep hameau (and herdr, when it is installed) running
# without a terminal. herdr is optional: without it, sessions show from their hooks, read-only.
#
#   scripts/service.sh install     build, write the agents, load them (idempotent)
#   scripts/service.sh uninstall   unload and remove them (herdr itself keeps running)
#   scripts/service.sh restart     rebuild and restart hameau only
#   scripts/service.sh status      show both agents
#   scripts/service.sh plist       print the agents' plists, writes and loads nothing (tests)
set -euo pipefail

ROOT="${0:A:h:h}"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/hameau"
DOMAIN="gui/$(id -u)"
HERDR_LABEL="local.herdr.server"
UI_LABEL="local.hameau"
PORT="${HAMEAU_PORT:-7420}"

# Every value goes into the plist as XML text: a path with `&` or `<` (a folder named "R&D") would
# otherwise break the file, or add keys of its own.
xml() {
  local s="$1"
  s="${s//&/&amp;}"
  s="${s//</&lt;}"
  s="${s//>/&gt;}"
  s="${s//\"/&quot;}"
  s="${s//\'/&apos;}"
  print -rn -- "$s"
}

plist_herdr() {
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$HERDR_LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(xml "$ROOT/scripts/herdr-server.sh")</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>HERDR_BIN</key><string>$(xml "$HERDR_BIN")</string></dict>
  <key>RunAtLoad</key><true/>
  <!-- Restart only after a crash: exit 0 means "already running" or "stopped on purpose". -->
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$(xml "$LOGS/herdr-server.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOGS/herdr-server.log")</string>
</dict>
</plist>
PLIST
}

# Passes through optional settings that are set when the service is installed.
optional_env() {
  local name
  for name in "$@"; do
    [[ -n "${(P)name:-}" ]] && print -r -- "    <key>$name</key><string>$(xml "${(P)name}")</string>"
  done
  return 0
}

plist_ui() {
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$UI_LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(xml "$ROOT/scripts/hameau.sh")</string></array>
  <key>WorkingDirectory</key><string>$(xml "$ROOT")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HAMEAU_NODE</key><string>$(xml "$NODE_BIN")</string>
    <key>HAMEAU_PORT</key><string>$(xml "$PORT")</string>
$(optional_env HAMEAU_HOME HAMEAU_HTTP HAMEAU_MISSIONS HAMEAU_PIN_SPACE HAMEAU_HIRE_SPACE HAMEAU_CONFIG HAMEAU_TOKEN_FILE HAMEAU_SOCKET)
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$(xml "$LOGS/hameau.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOGS/hameau.log")</string>
</dict>
</plist>
PLIST
}

unload() { # bootout is asynchronous: wait until the job is really gone
  launchctl bootout "$DOMAIN/$1" 2>/dev/null || true
  for _ in {1..50}; do
    launchctl print "$DOMAIN/$1" >/dev/null 2>&1 || return 0
    sleep 0.1
  done
}

load() { # unload first so a changed plist is picked up
  unload "$1"
  launchctl bootstrap "$DOMAIN" "$AGENTS/$1.plist"
}

# herdr, when there is one: HERDR_BIN, else the PATH, else its usual place. Empty when absent.
find_herdr() {
  local b="${HERDR_BIN:-$(command -v herdr || echo "$HOME/.local/bin/herdr")}"
  [[ -x "$b" ]] && print -r -- "$b"
  return 0
}

http_off() { [[ "${(L)${HAMEAU_HTTP:-}}" == (off|0|false|no|non) ]]; }

# The Bureau: built from the source when the dev tools are installed (a git checkout after npm
# install); a release archive ships it built, with no node_modules at all.
build_bureau() {
  http_off && return 0
  if [[ -x "$ROOT/node_modules/.bin/vite" ]]; then
    (cd "$ROOT" && npm run -s build)
  elif [[ ! -f "$ROOT/dist/index.html" ]]; then
    echo "dist/ absent et outils de build non installés : lance 'npm install' (ou prends l'archive de la release)" >&2
    exit 1
  fi
}

case "${1:-}" in
  install)
    NODE_BIN="$(command -v node || true)"
    [[ -x "$NODE_BIN" ]] || { echo "node introuvable dans le PATH (Node 24 ou plus)" >&2; exit 1; }
    [[ "${NODE_BIN:A}" ]] && NODE_BIN="${NODE_BIN:A}" # resolve nvm shims to a real binary
    HERDR_BIN="$(find_herdr)"
    mkdir -p "$AGENTS" "$LOGS"
    chmod +x "$ROOT"/scripts/*.sh
    build_bureau
    plist_ui > "$AGENTS/$UI_LABEL.plist"
    plutil -lint "$AGENTS/$UI_LABEL.plist" >/dev/null
    if [[ -n "$HERDR_BIN" ]]; then
      plist_herdr > "$AGENTS/$HERDR_LABEL.plist"
      plutil -lint "$AGENTS/$HERDR_LABEL.plist" >/dev/null
      load "$HERDR_LABEL"
    fi
    load "$UI_LABEL"
    if http_off; then echo "Installé, socket seul (HAMEAU_HTTP=off) : pas de port TCP ni de Bureau — logs : $LOGS"
    else echo "Installé. hameau écoute sur 127.0.0.1:$PORT — logs : $LOGS"
    fi
    if [[ -n "$HERDR_BIN" ]]; then echo "herdr : $HERDR_BIN (piloter les agents, lire leur écran, en embaucher)"
    else echo "herdr absent : tes sessions Claude Code apparaissent par leurs hooks, en lecture seule. Installe herdr puis relance 'install' pour les piloter."
    fi
    echo "Étape suivante : npm run hooks:install (une fois), puis hameau status"
    # The interface needs the local token: a one-time address, never the token itself.
    http_off || echo "Ouvre l'interface : npm run open (ou hameau open, une fois les hooks installés)"
    echo "node : $NODE_BIN (relancer 'install' après un changement de version de node)"
    ;;
  plist)
    NODE_BIN="${NODE_BIN:-$(command -v node)}"
    HERDR_BIN="$(find_herdr)"
    [[ -n "$HERDR_BIN" ]] && plist_herdr
    plist_ui
    ;;
  uninstall)
    for l in "$UI_LABEL" "$HERDR_LABEL"; do
      unload "$l"
      rm -f "$AGENTS/$l.plist"
    done
    echo "Désinstallé. Le serveur herdr déjà lancé continue de tourner."
    ;;
  restart)
    build_bureau
    launchctl kickstart -k "$DOMAIN/$UI_LABEL"
    echo "hameau relancé. Les sessions du navigateur restent valables (le jeton ne change pas)."
    ;;
  status)
    for l in "$UI_LABEL" "$HERDR_LABEL"; do
      [[ "$l" == "$HERDR_LABEL" && ! -f "$AGENTS/$l.plist" ]] && { echo "== $l"; echo "   non installé (herdr facultatif)"; continue; }
      echo "== $l"
      launchctl print "$DOMAIN/$l" 2>/dev/null | grep -E '^\s*(state|pid|last exit code|runs) =' || echo "   non installé"
    done
    ;;
  *)
    echo "usage: $0 install|uninstall|restart|status|plist" >&2
    exit 2
    ;;
esac
