#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

kind="${SOLACE_BACKUP_DB:-personal}"
case "$kind" in
  demo) filename=demo.sqlite ;;
  personal) filename=solace.sqlite ;;
  *) echo "SOLACE_BACKUP_DB must be demo or personal" >&2; exit 2 ;;
esac

snapshot=$(mktemp)
trap 'rm -f "$snapshot"' EXIT
bash deploy/sqlite-transfer.sh export "$kind" > "$snapshot"
restic backup --stdin --stdin-filename "$filename" --tag "solace-$kind" < "$snapshot"
restic forget --tag "solace-$kind" --group-by host,tags --keep-daily 7 --prune
