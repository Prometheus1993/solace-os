#!/usr/bin/env bash
set -euo pipefail

if [ "${SOLACE_DEMO:-1}" = "0" ]; then
  npm run cli seed
else
  export SOLACE_DEMO=1
  [ -f data/demo.sqlite ] || npm run cli seed -- --demo
fi

exec node --import tsx backend/server/src/index.ts
