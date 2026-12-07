#!/bin/zsh -l
# launchd wrapper: start the herdr server at login, unless one is already running
# (e.g. started earlier by the herdr client). Login shell so herdr's terminals
# inherit the user's environment (PATH, Homebrew…), not launchd's minimal one.
HERDR="${HERDR_BIN:-$HOME/.local/bin/herdr}"

if "$HERDR" status server 2>/dev/null | grep -q '^ *status: running$'; then
  echo "$(date '+%F %T') herdr server already running, nothing to do"
  exit 0 # success: launchd does not restart us
fi

echo "$(date '+%F %T') starting herdr server"
exec "$HERDR" server
