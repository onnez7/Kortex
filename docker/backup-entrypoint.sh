#!/bin/sh
set -eu

RAW_INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
case "${RAW_INTERVAL}" in
  ''|*[!0-9]*)
    INTERVAL=86400
    ;;
  *)
    INTERVAL="${RAW_INTERVAL}"
    if [ "${INTERVAL}" -lt 60 ]; then
      INTERVAL=60
    fi
    ;;
esac

SLEEP_PID=""
STOPPED=0

handle_stop() {
  STOPPED=1
  if [ -n "${SLEEP_PID}" ]; then
    kill "${SLEEP_PID}" 2>/dev/null || true
  fi
}

trap handle_stop INT TERM
date +%s > /tmp/last-backup-ok 2>/dev/null || true

while [ "${STOPPED}" -eq 0 ]; do
  sleep "${INTERVAL}" &
  SLEEP_PID=$!
  wait "${SLEEP_PID}" || true
  SLEEP_PID=""
  if [ "${STOPPED}" -ne 0 ]; then
    break
  fi
  /usr/local/bin/kortex-backup || echo "[Kortex Backup] AVISO: execução retornou erro; próximo ciclo em ${INTERVAL}s." >&2
done
