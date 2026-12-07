#!/bin/zsh -l
# launchd wrapper: serve the built hameau (dist/) with the bridge server.
cd "${0:A:h}/.." || exit 1
NODE="${HAMEAU_NODE:-node}"

# The Bureau's files are needed only when it is served (not with HAMEAU_HTTP=off).
if [[ "${(L)${HAMEAU_HTTP:-}}" != (off|0|false|no|non) && ! -f dist/index.html ]]; then
  echo "$(date '+%F %T') dist/ missing: run 'npm run build' in $PWD" >&2
  exit 1
fi

exec "$NODE" server/index.ts
