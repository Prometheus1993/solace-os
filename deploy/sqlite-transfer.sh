#!/usr/bin/env bash
# Export a consistent live SQLite snapshot, or import one into an unused Compose volume.
set -euo pipefail

case "${2:-}" in
  demo) db=demo.sqlite ;;
  personal) db=solace.sqlite ;;
  *) echo "Usage: $0 export|import demo|personal" >&2; exit 2 ;;
esac

case "${1:-}" in
  export)
    docker compose exec -T solace sh -eu -c '
      umask 077
      scratch=$(mktemp -d)
      trap '\''rm -rf "$scratch"'\'' EXIT
      sqlite3 -readonly "/app/data/$1" ".timeout 5000" ".backup $scratch/snapshot.sqlite"
      sqlite3 "$scratch/snapshot.sqlite" "PRAGMA journal_mode=DELETE;" > /dev/null
      [ "$(sqlite3 -readonly "$scratch/snapshot.sqlite" "PRAGMA integrity_check;")" = ok ]
      cat "$scratch/snapshot.sqlite"
    ' sh "$db" </dev/null
    ;;
  import)
    docker compose run --rm --no-deps -T --entrypoint sh solace -eu -c '
      umask 077
      destination="/app/data/$1"
      scratch=$(mktemp /app/data/.restore.XXXXXX)
      trap '\''rm -f "$scratch" "$scratch-wal" "$scratch-shm"'\'' EXIT
      cat > "$scratch"
      [ -s "$scratch" ]
      [ "$(sqlite3 -readonly "$scratch" "PRAGMA integrity_check;")" = ok ]
      schema=$(sqlite3 -readonly "$scratch" "SELECT name FROM sqlite_schema;")
      printf "%s\n" "$schema" | grep -Fxq strength_sessions
      printf "%s\n" "$schema" | grep -Fxq athlete_config
      # A hard link publishes the checked file atomically and refuses an existing destination.
      [ ! -e "$destination-wal" ] && [ ! -e "$destination-shm" ]
      ln "$scratch" "$destination"
    ' sh "$db"
    ;;
  *) echo "Usage: $0 export|import demo|personal" >&2; exit 2 ;;
esac
